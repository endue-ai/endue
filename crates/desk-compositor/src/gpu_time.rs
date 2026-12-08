//! What a frame takes the GPU (#898, ADR 0417): a timestamp where its first pass begins and one
//! where its last ends, for a frame that was asked about (`Compositor::time_frame`). Nothing waits for
//! them. Each call of `Compositor::gpu_times` takes every frame not read yet a step on: once the GPU
//! is done with the frame its timestamps are copied to where they can be read, and once that is
//! done they are. wgpu says that the GPU is done at a later submit or poll, so a time comes some
//! frames after its own.
//!
//! The copy waits for the frame to be done because Metal puts nothing in order by its timestamps.
//! Copied by the frame's own commands, most of them read 0 on an M4 Max: the pass had not ended.

use std::sync::Arc;
use std::sync::atomic::{AtomicU8, Ordering};
use std::time::Duration;

/// The most frames whose times are not read yet. One more is drawn untimed.
const SLOTS: u32 = 8;
/// A slot's timestamps: where its first pass begins, and where its last ends.
const STAMPS: u32 = 2;
const BYTES: u64 = (STAMPS * wgpu::QUERY_SIZE) as u64;

/// How far a slot is: its frame is being drawn, or drawn; its timestamps are being copied, or
/// there. `GONE` when they are not to be had: the device is lost, or wgpu dropped what was to say
/// so, as it does when it refuses to configure a surface.
const DRAWING: u8 = 0;
const DRAWN: u8 = 1;
const COPYING: u8 = 2;
const THERE: u8 = 3;
const GONE: u8 = 4;

/// What a frame took the GPU.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct GpuTime {
    /// The number it was given.
    pub frame: u64,
    /// From where its first pass began to where its last ended.
    pub took: Duration,
}

/// What wgpu is given to say that a slot is a step on. Dropped without a word, the slot is `GONE`.
struct Next(Option<Arc<AtomicU8>>);

impl Next {
    fn of(state: &Arc<AtomicU8>) -> Next {
        Next(Some(Arc::clone(state)))
    }

    fn is(mut self, now: u8) {
        if let Some(state) = self.0.take() {
            state.store(now, Ordering::Release);
        }
    }
}

impl Drop for Next {
    fn drop(&mut self) {
        if let Some(state) = self.0.take() {
            state.store(GONE, Ordering::Release);
        }
    }
}

struct Slot {
    buffer: wgpu::Buffer,
    /// The frame whose times it has, or will have.
    frame: Option<u64>,
    state: Arc<AtomicU8>,
}

impl Slot {
    /// How far its frame is, if it has one.
    fn state(&self) -> Option<u8> {
        self.frame.map(|_| self.state.load(Ordering::Acquire))
    }
}

/// The timestamps of one device.
pub(crate) struct Timer {
    stamps: wgpu::QuerySet,
    resolved: wgpu::Buffer,
    slots: Vec<Slot>,
    /// Nanoseconds a tick.
    period: f64,
}

impl Timer {
    /// A timer, if `device` was made with timestamps.
    pub fn new(device: &wgpu::Device, queue: &wgpu::Queue) -> Option<Timer> {
        if !device.features().contains(wgpu::Features::TIMESTAMP_QUERY) {
            return None;
        }
        let resolve = wgpu::BufferUsages::QUERY_RESOLVE | wgpu::BufferUsages::COPY_SRC;
        let slots = (0..SLOTS).map(|_| Slot {
            buffer: buffer(device, BYTES, READ),
            frame: None,
            state: Arc::default(),
        });
        Some(Timer {
            stamps: device.create_query_set(&wgpu::QuerySetDescriptor {
                label: Some("desk-compositor timestamps"),
                ty: wgpu::QueryType::Timestamp,
                count: SLOTS * STAMPS,
            }),
            resolved: buffer(device, resolved(SLOTS), resolve),
            slots: slots.collect(),
            period: f64::from(queue.get_timestamp_period()),
        })
    }

    /// The slot that times `frame`, if one is free.
    pub fn begin(&mut self, frame: u64) -> Option<u32> {
        let (n, free) = (0..)
            .zip(&mut self.slots)
            .find(|(_, s)| s.frame.is_none())?;
        free.frame = Some(frame);
        free.state.store(DRAWING, Ordering::Relaxed);
        Some(n)
    }

    /// What a pass of the frame `slot` times writes: where the `first` begins, where the `last`
    /// ends.
    pub fn writes(
        &self,
        slot: u32,
        first: bool,
        last: bool,
    ) -> wgpu::RenderPassTimestampWrites<'_> {
        wgpu::RenderPassTimestampWrites {
            query_set: &self.stamps,
            beginning_of_pass_write_index: first.then_some(slot * STAMPS),
            end_of_pass_write_index: last.then_some(slot * STAMPS + 1),
        }
    }

    /// The commands of that pass are submitted.
    pub fn submitted(&self, slot: u32, queue: &wgpu::Queue) {
        let next = Next::of(&self.slots[slot as usize].state);
        queue.on_submitted_work_done(move || next.is(DRAWN));
    }

    /// Take every frame not read yet a step on: the times that came since the last call, by their
    /// frames' numbers.
    pub fn read(&mut self, device: &wgpu::Device, queue: &wgpu::Queue) -> Vec<GpuTime> {
        let mut times = Vec::new();
        for slot in &mut self.slots {
            let there = slot.state() == Some(THERE);
            let done = there || slot.state() == Some(GONE);
            let Some(frame) = slot.frame.take_if(|_| done) else {
                continue;
            };
            if !there {
                // wgpu may hold the old one mapped, or about to be.
                slot.buffer = buffer(device, BYTES, READ);
            } else if let Some(ticks) = slot.ticks() {
                #[expect(
                    clippy::cast_possible_truncation,
                    clippy::cast_sign_loss,
                    reason = "whole nanoseconds; no frame takes the 584 years they end at"
                )]
                let took = Duration::from_nanos((ticks as f64 * self.period) as u64);
                times.push(GpuTime { frame, took });
            }
        }
        times.sort_unstable_by_key(|time| time.frame);
        self.copy(device, queue);
        times
    }

    /// Have the GPU copy the timestamps of the frames it is done with, each to its slot's buffer.
    fn copy(&self, device: &wgpu::Device, queue: &wgpu::Queue) {
        let drawn = (0..).zip(&self.slots);
        let drawn: Vec<_> = drawn.filter(|(_, s)| s.state() == Some(DRAWN)).collect();
        if drawn.is_empty() {
            return;
        }
        let mut encoder = device.create_command_encoder(&wgpu::CommandEncoderDescriptor {
            label: Some("desk-compositor timestamps"),
        });
        for &(n, slot) in &drawn {
            let (first, at) = (n * STAMPS, resolved(n));
            encoder.resolve_query_set(&self.stamps, first..first + STAMPS, &self.resolved, at);
            encoder.copy_buffer_to_buffer(&self.resolved, at, &slot.buffer, 0, BYTES);
        }
        queue.submit([encoder.finish()]);
        for (_, slot) in drawn {
            slot.state.store(COPYING, Ordering::Relaxed);
            let next = Next::of(&slot.state);
            slot.buffer
                .map_async(wgpu::MapMode::Read, .., move |there| {
                    next.is(if there.is_ok() { THERE } else { GONE });
                });
        }
    }
}

impl Slot {
    /// The ticks between its timestamps, its buffer being there; none where the GPU left one out.
    fn ticks(&self) -> Option<u64> {
        let stamps: Option<[u64; 2]> = (self.buffer.get_mapped_range(..).ok())
            .map(|bytes| bytemuck::pod_read_unaligned(&bytes));
        self.buffer.unmap();
        let [begins, ends] = stamps?;
        (begins > 0 && ends > begins).then(|| ends - begins)
    }
}

/// What a slot's buffer is for.
const READ: wgpu::BufferUsages = wgpu::BufferUsages::COPY_DST.union(wgpu::BufferUsages::MAP_READ);

fn buffer(device: &wgpu::Device, size: u64, usage: wgpu::BufferUsages) -> wgpu::Buffer {
    device.create_buffer(&wgpu::BufferDescriptor {
        label: Some("desk-compositor timestamps"),
        size,
        usage,
        mapped_at_creation: false,
    })
}

/// Where `slot`'s timestamps are resolved to.
fn resolved(slot: u32) -> u64 {
    u64::from(slot) * wgpu::QUERY_RESOLVE_BUFFER_ALIGNMENT
}

#[cfg(test)]
mod tests {
    use std::sync::atomic::Ordering;

    use super::{DRAWN, GONE, Next, THERE};

    #[test]
    fn a_slot_is_gone_once_what_was_to_say_how_far_it_is_is_dropped() {
        let state = std::sync::Arc::default();
        Next::of(&state).is(DRAWN);
        assert_eq!(state.load(Ordering::Relaxed), DRAWN, "what it said stays");
        drop(Next::of(&state));
        assert_eq!(state.load(Ordering::Relaxed), GONE);
        Next::of(&state).is(THERE);
        assert_eq!(state.load(Ordering::Relaxed), THERE);
    }
}

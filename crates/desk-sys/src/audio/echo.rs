//! Her voice taken out of the microphone (ADR 0610): WebRTC's echo canceller (AEC3, the pure Rust
//! `sonora` port) fed with what the desk's own output played, `Reference`, as the far end.
//!
//! macOS voice processing was not used: it cancels only what plays through its own unit and ducks
//! every other sound, her voice from another process included. AEC3 works the same on every OS and
//! estimates the delay between the speaker and the microphone itself (up to about half a second).
//!
//! The output writes each piece it hands the device into `Reference` at 16 kHz; each capture's
//! `Canceller` reads it at its own pace, 10 ms for every 10 ms of microphone, never more than a
//! little behind the newest sample, so the far end always leads the echo it explains.

use std::sync::{Arc, Mutex, MutexGuard};

use sonora::config::EchoCanceller;
use sonora::{AudioProcessing, Config, StreamConfig};
use sonora_aec3::config::EchoCanceller3Config;

/// The rate the reference is kept at and the only capture rate a canceller serves.
pub const ECHO_RATE: u32 = 16_000;
/// 10 ms at `ECHO_RATE`: what AEC3 takes at once (a test holds the two together).
const BLOCK: usize = 160;
/// How strong AEC3 takes the echo to be before it has measured it. WebRTC's default, 1, lets her
/// voice through for about half a second while the filter first converges; 10 holds it under until
/// then, measured on the recorded voices of `tests/echo.rs`.
const FIRST_ECHO_GAIN: f32 = 10.0;
/// Two seconds of reference.
const KEPT: usize = 200 * BLOCK;
/// A reader more than this behind the newest reference skips ahead to `LEAD` behind it. The far end
/// must never trail the echo it explains: a device's pull leaves the reader one pull behind, which
/// the output's own latency covers, and anything more is clock drift or a stall.
const CATCH_UP: usize = 4 * BLOCK;
const LEAD: usize = BLOCK;

/// `n` samples in the count `written` keeps: a length always fits in 64 bits.
fn wide(n: usize) -> u64 {
    u64::try_from(n).unwrap_or(u64::MAX)
}

/// Where sample number `n` sits in the ring, which is under `KEPT` and so a length.
fn slot(n: u64) -> usize {
    usize::try_from(n % wide(KEPT)).unwrap_or(0)
}

/// What the desk's own output played, newest last, shared by the output and every canceller.
#[derive(Clone, Default)]
pub struct Reference {
    ring: Arc<Mutex<Ring>>,
}

#[derive(Default)]
struct Ring {
    samples: Vec<f32>,
    /// Samples ever written; the ring holds the last `KEPT` of them.
    written: u64,
}

impl Reference {
    /// Add what the output handed the device, mono at `ECHO_RATE`, -1.0..=1.0.
    pub fn write(&self, samples: &[f32]) {
        let mut ring = self.lock();
        if ring.samples.len() < KEPT {
            ring.samples.resize(KEPT, 0.0);
        }
        for &sample in samples {
            let at = slot(ring.written);
            ring.samples[at] = sample;
            ring.written += 1;
        }
    }

    /// Samples ever written.
    pub fn written(&self) -> u64 {
        self.lock().written
    }

    /// A reader from now on: it hears only what is written after it.
    fn reader(&self) -> u64 {
        self.written()
    }

    /// The next `out.len()` samples from `*at`, catching up when far behind; silence where nothing
    /// was written yet (the output is quiet).
    fn read(&self, at: &mut u64, out: &mut [f32]) {
        let ring = self.lock();
        if ring.written.saturating_sub(*at) > wide(CATCH_UP) {
            *at = ring.written - wide(LEAD);
        }
        for sample in out.iter_mut() {
            *sample = if *at < ring.written && !ring.samples.is_empty() {
                let value = ring.samples[slot(*at)];
                *at += 1;
                value
            } else {
                0.0
            };
        }
    }

    fn lock(&self) -> MutexGuard<'_, Ring> {
        self.ring.lock().unwrap_or_else(|e| e.into_inner())
    }
}

/// One capture's echo canceller over the shared reference.
pub struct Canceller {
    apm: AudioProcessing,
    reference: Reference,
    at: u64,
    far: Vec<f32>,
    near: Vec<f32>,
    clean: Vec<f32>,
    spare: Vec<f32>,
}

impl Canceller {
    /// A canceller for a capture at `sample_rate`; `None` for any rate but `ECHO_RATE`.
    pub fn new(reference: &Reference, sample_rate: u32) -> Option<Self> {
        if sample_rate != ECHO_RATE {
            return None;
        }
        let config = Config {
            echo_canceller: Some(EchoCanceller::default()),
            ..Default::default()
        };
        let mut aec3 = EchoCanceller3Config::default();
        aec3.ep_strength.default_gain = FIRST_ECHO_GAIN;
        let stream = StreamConfig::new(ECHO_RATE, 1);
        let apm = AudioProcessing::builder()
            .config(config)
            .echo_canceller3_config(aec3)
            .capture_config(stream)
            .render_config(stream)
            .build();
        Some(Self {
            apm,
            at: reference.reader(),
            reference: reference.clone(),
            far: vec![0.0; BLOCK],
            near: vec![0.0; BLOCK],
            clean: vec![0.0; BLOCK],
            spare: vec![0.0; BLOCK],
        })
    }

    /// Take her voice out of `samples`, in place: any whole number of 10 ms blocks (a capture's
    /// 20 ms frame is two). A tail shorter than a block passes unchanged.
    pub fn process(&mut self, samples: &mut [i16]) {
        for block in samples.as_chunks_mut::<BLOCK>().0 {
            self.reference.read(&mut self.at, &mut self.far);
            for (near, &sample) in self.near.iter_mut().zip(block.iter()) {
                *near = f32::from(sample) / 32768.0;
            }
            let rendered = self
                .apm
                .process_render_f32(&[&self.far], &mut [&mut self.spare]);
            let cleaned = self
                .apm
                .process_capture_f32(&[&self.near], &mut [&mut self.clean]);
            // A block the canceller refuses passes as it came, rather than going quiet.
            if rendered.is_err() || cleaned.is_err() {
                continue;
            }
            for (sample, &clean) in block.iter_mut().zip(self.clean.iter()) {
                *sample = super::pipeline::pcm(clean);
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_block_is_ten_milliseconds_and_the_ring_two_seconds() {
        assert_eq!(u32::try_from(BLOCK * 100), Ok(ECHO_RATE));
        assert_eq!(u32::try_from(KEPT), Ok(2 * ECHO_RATE));
    }

    #[test]
    fn a_reader_hears_only_what_comes_after_it_and_never_falls_far_behind() {
        let reference = Reference::default();
        reference.write(&[0.5; 100]);
        let mut at = reference.reader();
        let mut out = [1.0f32; BLOCK];
        reference.read(&mut at, &mut out);
        assert!(out.iter().all(|&s| s == 0.0), "nothing new is silence");
        reference.write(&vec![0.25; 2 * BLOCK]);
        reference.read(&mut at, &mut out);
        assert_eq!(
            at,
            reference.written() - BLOCK as u64,
            "a pull's worth waits its turn"
        );
        assert!(out.iter().all(|&s| s == 0.25));
        reference.write(&vec![0.75; 10 * BLOCK]);
        let mut late = [0.0f32; 4];
        reference.read(&mut at, &mut late);
        assert_eq!(
            at,
            reference.written() - LEAD as u64 + 4,
            "far behind, it skips ahead"
        );
        assert!(late.iter().all(|&s| s == 0.75));
    }

    #[test]
    fn only_a_16_khz_capture_has_a_canceller() {
        let reference = Reference::default();
        assert!(Canceller::new(&reference, 16_000).is_some());
        assert!(Canceller::new(&reference, 48_000).is_none());
    }
}

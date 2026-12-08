//! A frame's commands: the uniforms of its items and its blurs' passes, the smaller copies its
//! surfaces read, its layers, and the pass that draws the frame itself.

use std::ops::Range;

use crate::blur::From;
use crate::convert::{count, px_in};
use crate::draw_list::{ItemKind, Read};
use crate::gpu_time::Timer;
use crate::pipelines::ITEM_SIZE;
use crate::scene::{Scene, Wallpaper};
use crate::types::Rect;

use super::Compositor;
use super::backdrops::Backdrop;

/// The frame's passes as they are encoded.
struct Passes<'a> {
    encoder: wgpu::CommandEncoder,
    /// What times them, and the slot it has for that.
    timed: Option<(&'a Timer, u32)>,
    count: usize,
    draws: usize,
}

impl Passes<'_> {
    /// The next pass, which draws into `view`: over what is there, or over `clear`. The time begins
    /// with the first and ends with the `last`.
    fn begin(
        &mut self,
        view: &wgpu::TextureView,
        clear: Option<wgpu::Color>,
        last: bool,
    ) -> wgpu::RenderPass<'_> {
        let first = self.count == 0;
        self.count += 1;
        let timed = self.timed.filter(|_| first || last);
        self.encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
            label: Some("desk-compositor"),
            color_attachments: &[Some(wgpu::RenderPassColorAttachment {
                view,
                resolve_target: None,
                depth_slice: None,
                ops: wgpu::Operations {
                    load: clear.map_or(wgpu::LoadOp::Load, wgpu::LoadOp::Clear),
                    store: wgpu::StoreOp::Store,
                },
            })],
            timestamp_writes: timed.map(|(timer, slot)| timer.writes(slot, first, last)),
            ..Default::default()
        })
    }
}

impl Compositor {
    /// The uniforms of the items, and then of the blurs' passes, to the GPU.
    pub(super) fn upload(&mut self) {
        let (items, blocks) = (&self.list.items, &self.backdrops.blocks);
        let count = items.len() + blocks.len();
        if count > self.capacity {
            self.capacity = count.next_power_of_two();
            self.uniforms = item_buffer(&self.device, self.stride, self.capacity);
            self.uniforms_group = self.pipelines.items_group(&self.device, &self.uniforms);
        }
        let stride = self.stride as usize;
        self.staging.clear();
        self.staging.resize(count * stride, 0);
        let items = items.iter().map(|item| bytemuck::bytes_of(&item.uniform));
        let all = items.chain(blocks.iter().map(bytemuck::bytes_of));
        for (block, chunk) in all.zip(self.staging.chunks_exact_mut(stride)) {
            chunk[..ITEM_SIZE].copy_from_slice(block);
        }
        if !self.staging.is_empty() {
            self.queue.write_buffer(&self.uniforms, 0, &self.staging);
        }
    }

    /// Draw the smaller copies, the layers and then the frame itself, into `target`, timed in the
    /// timer's slot `timed`: how many passes and draw calls.
    pub(super) fn encode(
        &mut self,
        scene: &Scene,
        target: &wgpu::TextureView,
        size: (u32, u32),
        timed: Option<u32>,
    ) -> (usize, usize) {
        let clear = match scene.wallpaper() {
            Wallpaper::Solid(c) => wgpu::Color {
                r: f64::from(c.r * c.a),
                g: f64::from(c.g * c.a),
                b: f64::from(c.b * c.a),
                a: f64::from(c.a),
            },
            _ => wgpu::Color::BLACK,
        };
        let mut encoder = self
            .device
            .create_command_encoder(&wgpu::CommandEncoderDescriptor {
                label: Some("desk-compositor"),
            });
        let timed = self.timer.as_ref().zip(timed);
        let count = (self.copies).draw(
            scene.id(),
            &self.pipelines.halve,
            &mut encoder,
            &self.textures,
            timed.map(|(timer, slot)| timer.writes(slot, true, false)),
        );
        let mut passes = Passes {
            encoder,
            timed,
            count,
            draws: count,
        };
        for layer in &self.list.layers {
            let nothing = wgpu::Color::TRANSPARENT;
            let (items, bounds) = (layer.items.clone(), layer.bounds);
            let (first, clear) = self.behind(
                &mut passes,
                layer.target,
                items.clone(),
                bounds,
                size,
                nothing,
            );
            self.part(
                &mut passes,
                layer.target,
                first..items.end,
                bounds,
                size,
                clear,
            );
        }
        let whole = Rect::new(0.0, 0.0, size.0 as f32, size.1 as f32);
        let mut items = 0..self.list.own;
        if let Some((under, shown)) = self.backdrops.under {
            let (first, _) = self.behind(&mut passes, under, items.clone(), whole, size, clear);
            // What is drawn so far, and then the last backdrop and what is over it.
            let mut pass = passes.begin(target, Some(clear), true);
            let mut draws = self.draw_items(&mut pass, shown..shown + 1, whole);
            items.start = first;
            draws += self.draw_items(&mut pass, items, whole);
            drop(pass);
            passes.draws += draws;
        } else {
            let mut pass = passes.begin(target, Some(clear), true);
            let draws = self.draw_items(&mut pass, items, whole);
            drop(pass);
            passes.draws += draws;
        }
        self.queue.submit([passes.encoder.finish()]);
        if let Some((timer, slot)) = timed {
            timer.submitted(slot, &self.queue);
        }
        (passes.count, passes.draws)
    }

    /// Draw `items` into `target`, over `clear` or what is there, as [`draw_items`](Self::draw_items)
    /// does: `area`'s corner is the target's first pixel, in a frame of `size`.
    fn part(
        &self,
        passes: &mut Passes<'_>,
        target: usize,
        items: Range<usize>,
        area: Rect,
        size: (u32, u32),
        clear: Option<wgpu::Color>,
    ) {
        let Some((view, _)) = self.targets.get(target) else {
            return;
        };
        let mut pass = passes.begin(view, clear, false);
        // Where the frame's pixels are, the area's first being the target's first.
        let (w, h) = (size.0 as f32, size.1 as f32);
        pass.set_viewport(-area.x, -area.y, w, h, 0.0, 1.0);
        let draws = self.draw_items(&mut pass, items, area);
        drop(pass);
        passes.draws += draws;
    }

    /// Draw those of `items` that the backdrops among them are over into `target`, as
    /// [`part`](Self::part) does, beginning with `clear`, and blur what is behind each of them. The
    /// first item left, and what the rest is drawn over: `clear` where nothing is drawn yet.
    fn behind(
        &self,
        passes: &mut Passes<'_>,
        target: usize,
        items: Range<usize>,
        area: Rect,
        size: (u32, u32),
        clear: wgpu::Color,
    ) -> (usize, Option<wgpu::Color>) {
        let (mut first, mut clear) = (items.start, Some(clear));
        let drawn = self.targets.get(target);
        for backdrop in &self.backdrops.all {
            if !items.contains(&backdrop.item) {
                continue;
            }
            let Some((_, drawn)) = drawn else { break };
            self.part(passes, target, first..backdrop.item, area, size, clear);
            self.blur(passes, backdrop, drawn);
            (first, clear) = (backdrop.item, None);
        }
        (first, clear)
    }

    /// Blur what `drawn` reads, as `backdrop` says.
    fn blur(&self, passes: &mut Passes<'_>, backdrop: &Backdrop, drawn: &wgpu::BindGroup) {
        let own = |number| backdrop.target(number).and_then(|n| self.targets.get(n));
        for (n, step) in backdrop.steps.iter().enumerate() {
            let from = match step.from {
                From::Drawn => Some(drawn),
                From::Own(number) => own(number).map(|(_, group)| group),
            };
            let (Some(from), Some((into, _))) = (from, own(step.into)) else {
                return;
            };
            let mut pass = passes.begin(into, Some(wgpu::Color::TRANSPARENT), false);
            let (w, h) = step.size;
            pass.set_viewport(0.0, 0.0, w as f32, h as f32, 0.0, 1.0);
            pass.set_pipeline(&self.pipelines.blur);
            let block = self.list.items.len() + backdrop.block + n;
            pass.set_bind_group(0, &self.uniforms_group, &[self.offset(block)]);
            pass.set_bind_group(1, from, &[]);
            pass.draw(0..3, 0..1);
            drop(pass);
            passes.draws += 1;
        }
    }

    /// Draw `items` in `pass`, whose first pixel is the frame's at `area`'s corner: those on `area`.
    /// How many draw calls.
    fn draw_items(
        &self,
        pass: &mut wgpu::RenderPass<'_>,
        items: Range<usize>,
        area: Rect,
    ) -> usize {
        if let Some(glyphs) = self.text.buffer() {
            pass.set_vertex_buffer(0, glyphs.slice(..));
        }
        let mut draws = 0;
        let mut current: Option<&wgpu::RenderPipeline> = None;
        for index in items {
            let item = &self.list.items[index];
            let scissor = item.scissor.unwrap_or(area).intersect(&area);
            let Some(scissor) = scissor.map(|s| s.translate(-area.min()).round_out()) else {
                continue;
            };
            let (pipeline, group, instances) = match item.kind {
                ItemKind::Shape => (&self.pipelines.shape, None, 0..1),
                ItemKind::Surface { texture, read } => {
                    let pipeline = match read {
                        Read::Exact => &self.pipelines.surface_exact,
                        Read::Filtered | Read::Smaller => &self.pipelines.surface,
                    };
                    let group = match read {
                        Read::Smaller => self.copies.group(texture),
                        _ => self.textures.get(&texture).map(|t| &t.group),
                    };
                    let Some(group) = group else { continue };
                    (pipeline, Some(group), 0..1)
                }
                ItemKind::Text { first, count } => match self.text.group() {
                    Some(atlas) => (&self.pipelines.glyph, Some(atlas), first..first + count),
                    None => continue,
                },
                ItemKind::Layer { target } => match self.targets.get(target) {
                    Some((_, group)) => (&self.pipelines.surface_exact, Some(group), 0..1),
                    None => continue,
                },
                ItemKind::Backdrop { .. } => {
                    let result = self.backdrops.of(index).and_then(Backdrop::result);
                    match result.and_then(|target| self.targets.get(target)) {
                        Some((_, group)) => (&self.pipelines.backdrop, Some(group), 0..1),
                        None => continue,
                    }
                }
            };
            if current != Some(pipeline) {
                pass.set_pipeline(pipeline);
                current = Some(pipeline);
            }
            let (x, y) = (px_in(scissor.x), px_in(scissor.y));
            let width = px_in(scissor.width).min(px_in(area.width).saturating_sub(x));
            let height = px_in(scissor.height).min(px_in(area.height).saturating_sub(y));
            pass.set_scissor_rect(x, y, width, height);
            pass.set_bind_group(0, &self.uniforms_group, &[self.offset(index)]);
            if let Some(group) = group {
                pass.set_bind_group(1, group, &[]);
            }
            pass.draw(0..6, instances);
            draws += 1;
        }
        draws
    }

    /// Where uniform block `index` starts. One past 32 bits, in a buffer no device makes, stays out of
    /// the buffer, and wgpu refuses it.
    fn offset(&self, index: usize) -> u32 {
        count(index).saturating_mul(self.stride)
    }
}

pub(super) fn item_buffer(device: &wgpu::Device, stride: u32, capacity: usize) -> wgpu::Buffer {
    device.create_buffer(&wgpu::BufferDescriptor {
        label: Some("desk-compositor items"),
        size: stride as u64 * capacity as u64,
        usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
        mapped_at_creation: false,
    })
}

//! A frame's commands: the items' uniforms, the smaller copies its surfaces read, its layers, and
//! the pass that draws the frame itself.

use std::ops::Range;

use crate::draw_list::{ItemKind, Read};
use crate::pipelines::ITEM_SIZE;
use crate::scene::{Scene, Wallpaper};
use crate::types::Rect;

use super::Compositor;

impl Compositor {
    /// The items' uniforms, to the GPU.
    pub(super) fn upload(&mut self) {
        if self.list.items.len() > self.capacity {
            self.capacity = self.list.items.len().next_power_of_two();
            self.uniforms = item_buffer(&self.device, self.stride, self.capacity);
            self.uniforms_group = self.pipelines.items_group(&self.device, &self.uniforms);
        }
        let stride = self.stride as usize;
        self.staging.clear();
        self.staging.resize(self.list.items.len() * stride, 0);
        for (item, chunk) in self
            .list
            .items
            .iter()
            .zip(self.staging.chunks_exact_mut(stride))
        {
            chunk[..ITEM_SIZE as usize].copy_from_slice(bytemuck::bytes_of(&item.uniform));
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
        let timed = self.timer.as_ref().zip(timed);
        let writes = |first: bool, last: bool| {
            let timed = timed.filter(|_| first || last);
            timed.map(|(timer, slot)| timer.writes(slot, first, last))
        };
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
        let mut passes = (self.copies).draw(
            scene.id(),
            &self.pipelines.halve,
            &mut encoder,
            &self.textures,
            writes(true, false),
        );
        let mut draws = 0;
        for layer in &self.list.layers {
            let Some((view, _)) = self.targets.get(layer.target) else {
                continue;
            };
            let nothing = wgpu::Color::TRANSPARENT;
            let mut pass = begin(&mut encoder, view, nothing, writes(passes == 0, false));
            // Where the frame's pixels are, the layer's first being the target's first.
            let (w, h) = (size.0 as f32, size.1 as f32);
            pass.set_viewport(-layer.bounds.x, -layer.bounds.y, w, h, 0.0, 1.0);
            draws += self.draw_items(&mut pass, layer.items.clone(), layer.bounds);
            passes += 1;
        }
        let mut pass = begin(&mut encoder, target, clear, writes(passes == 0, true));
        let whole = Rect::new(0.0, 0.0, size.0 as f32, size.1 as f32);
        draws += self.draw_items(&mut pass, 0..self.list.own, whole);
        drop(pass);
        passes += 1;
        self.queue.submit([encoder.finish()]);
        if let Some((timer, slot)) = timed {
            timer.submitted(slot, &self.queue);
        }
        (passes, draws)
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
            };
            if current != Some(pipeline) {
                pass.set_pipeline(pipeline);
                current = Some(pipeline);
            }
            pass.set_scissor_rect(
                scissor.x as u32,
                scissor.y as u32,
                (scissor.width as u32).min(area.width as u32 - scissor.x as u32),
                (scissor.height as u32).min(area.height as u32 - scissor.y as u32),
            );
            let offset = (index as u64 * self.stride) as u32;
            pass.set_bind_group(0, &self.uniforms_group, &[offset]);
            if let Some(group) = group {
                pass.set_bind_group(1, group, &[]);
            }
            pass.draw(0..6, instances);
            draws += 1;
        }
        draws
    }
}

/// A pass that draws into `view`, all of it `clear` first.
fn begin<'a>(
    encoder: &'a mut wgpu::CommandEncoder,
    view: &wgpu::TextureView,
    clear: wgpu::Color,
    timestamp_writes: Option<wgpu::RenderPassTimestampWrites<'_>>,
) -> wgpu::RenderPass<'a> {
    encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
        label: Some("desk-compositor"),
        color_attachments: &[Some(wgpu::RenderPassColorAttachment {
            view,
            resolve_target: None,
            depth_slice: None,
            ops: wgpu::Operations {
                load: wgpu::LoadOp::Clear(clear),
                store: wgpu::StoreOp::Store,
            },
        })],
        timestamp_writes,
        ..Default::default()
    })
}

pub(super) fn item_buffer(device: &wgpu::Device, stride: u64, capacity: usize) -> wgpu::Buffer {
    device.create_buffer(&wgpu::BufferDescriptor {
        label: Some("desk-compositor items"),
        size: stride * capacity as u64,
        usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
        mapped_at_creation: false,
    })
}

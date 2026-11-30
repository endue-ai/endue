//! A frame's commands: the items' uniforms, the smaller copies its surfaces read, and the pass that
//! draws the items.

use crate::draw_list::{ItemKind, Read};
use crate::pipelines::ITEM_SIZE;
use crate::scene::{Scene, Wallpaper};
use crate::types::Rect;

use super::Compositor;

impl Compositor {
    /// The items' uniforms, to the GPU.
    pub(super) fn upload(&mut self) {
        if self.items.len() > self.capacity {
            self.capacity = self.items.len().next_power_of_two();
            self.uniforms = item_buffer(&self.device, self.stride, self.capacity);
            self.uniforms_group = self.pipelines.items_group(&self.device, &self.uniforms);
        }
        let stride = self.stride as usize;
        self.staging.clear();
        self.staging.resize(self.items.len() * stride, 0);
        for (item, chunk) in self.items.iter().zip(self.staging.chunks_exact_mut(stride)) {
            chunk[..ITEM_SIZE as usize].copy_from_slice(bytemuck::bytes_of(&item.uniform));
        }
        if !self.staging.is_empty() {
            self.queue.write_buffer(&self.uniforms, 0, &self.staging);
        }
    }

    /// Draw the items into `target`, timed in the timer's slot `timed`: the draw calls.
    pub(super) fn encode(
        &mut self,
        scene: &Scene,
        target: &wgpu::TextureView,
        size: (u32, u32),
        timed: Option<u32>,
    ) -> usize {
        let timed = self.timer.as_ref().zip(timed);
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
        let first = timed.map(|(timer, slot)| timer.writes(slot, true, false));
        let copied = (self.copies).draw(
            scene.id(),
            &self.pipelines.halve,
            &mut encoder,
            &self.textures,
            first,
        );
        let mut draws = 0;
        {
            let mut pass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
                label: Some("desk-compositor"),
                color_attachments: &[Some(wgpu::RenderPassColorAttachment {
                    view: target,
                    resolve_target: None,
                    depth_slice: None,
                    ops: wgpu::Operations {
                        load: wgpu::LoadOp::Clear(clear),
                        store: wgpu::StoreOp::Store,
                    },
                })],
                timestamp_writes: timed.map(|(timer, slot)| timer.writes(slot, !copied, true)),
                ..Default::default()
            });
            let target_rect = Rect::new(0.0, 0.0, size.0 as f32, size.1 as f32);
            if let Some(glyphs) = self.text.buffer() {
                pass.set_vertex_buffer(0, glyphs.slice(..));
            }
            let mut current: Option<&wgpu::RenderPipeline> = None;
            for (index, item) in self.items.iter().enumerate() {
                let scissor = item.scissor.unwrap_or(target_rect).intersect(&target_rect);
                let Some(scissor) = scissor.map(|s| s.round_out()) else {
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
                };
                if current != Some(pipeline) {
                    pass.set_pipeline(pipeline);
                    current = Some(pipeline);
                }
                pass.set_scissor_rect(
                    scissor.x as u32,
                    scissor.y as u32,
                    (scissor.width as u32).min(size.0 - scissor.x as u32),
                    (scissor.height as u32).min(size.1 - scissor.y as u32),
                );
                let offset = (index as u64 * self.stride) as u32;
                pass.set_bind_group(0, &self.uniforms_group, &[offset]);
                if let Some(group) = group {
                    pass.set_bind_group(1, group, &[]);
                }
                pass.draw(0..6, instances);
                draws += 1;
            }
        }
        self.queue.submit([encoder.finish()]);
        if let Some((timer, slot)) = timed {
            timer.submitted(slot, &self.queue);
        }
        draws
    }
}

pub(super) fn item_buffer(device: &wgpu::Device, stride: u64, capacity: usize) -> wgpu::Buffer {
    device.create_buffer(&wgpu::BufferDescriptor {
        label: Some("desk-compositor items"),
        size: stride * capacity as u64,
        usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
        mapped_at_creation: false,
    })
}

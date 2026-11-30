//! The smaller copies of textures ([`crate::smaller`], ADR 0423), in textures of the compositor's
//! own: nothing is written to one that may be another process's. A copy is made by the first frame
//! that shows its surface small, and drawn again where its texture changed, only by a frame that
//! shows it. It is let go once the last frame of no scene shows it: an idle desk draws no more
//! frames, so nothing is kept for a later one.

use std::collections::{BTreeSet, HashMap};

use super::Registered;
use crate::faults::{self, Fault};
use crate::pipelines::{COPIES, Pipelines};
use crate::smaller::Layout;
use crate::types::{Rect, TextureId};

/// Texels, from `x0 y0` up to `x1 y1`.
type Area = [u32; 4];

/// One level of a copy: what is drawn into, and what the next one is drawn from.
struct Level {
    view: wgpu::TextureView,
    group: wgpu::BindGroup,
}

struct Copy {
    layout: Layout,
    levels: Vec<Level>,
    /// What reads all of them.
    group: wgpu::BindGroup,
    /// What changed in the texture since the copy was drawn.
    stale: Option<Area>,
    /// The scenes whose last frame shows it.
    scenes: BTreeSet<u64>,
}

/// The copies a compositor holds, by what they are copies of.
#[derive(Default)]
pub(super) struct Copies {
    held: HashMap<TextureId, Copy>,
    /// The textures the GPU refused a copy of, and how it would have been.
    refused: HashMap<TextureId, Layout>,
    /// What blends two levels, once there was a copy.
    blend: Option<wgpu::Sampler>,
}

impl Copies {
    pub fn len(&self) -> usize {
        self.held.len()
    }

    /// `scene` shows no copy, until its next frame says which ([`show`](Self::show)).
    pub fn leave(&mut self, scene: u64) {
        for copy in self.held.values_mut() {
            copy.scenes.remove(&scene);
        }
    }

    /// Let go of the copies no scene shows.
    pub fn trim(&mut self) {
        self.held.retain(|_, copy| !copy.scenes.is_empty());
    }

    /// Have the copy of `id`, as `layout` says, for the frame of `scene`: whether there is one.
    pub fn show(
        &mut self,
        (device, pipelines): (&wgpu::Device, &Pipelines),
        scene: u64,
        id: TextureId,
        layout: Layout,
    ) -> bool {
        if (self.held.get(&id)).is_none_or(|copy| copy.layout != layout) {
            self.held.remove(&id);
            // Not asked for again on each frame: the surface reads the texture.
            if self.refused.get(&id) == Some(&layout) {
                return false;
            }
            let Ok(copy) = self.make(device, pipelines, layout) else {
                self.refused.insert(id, layout);
                return false;
            };
            self.held.insert(id, copy);
        }
        let copy = self.held.get_mut(&id);
        copy.map(|copy| copy.scenes.insert(scene)).is_some()
    }

    fn make(
        &mut self,
        device: &wgpu::Device,
        pipelines: &Pipelines,
        layout: Layout,
    ) -> Result<Copy, Fault> {
        let blend = match &mut self.blend {
            Some(made) => made,
            none => none.insert(faults::scoped(device, || {
                device.create_sampler(&wgpu::SamplerDescriptor {
                    label: Some("desk-compositor smaller copies"),
                    mag_filter: wgpu::FilterMode::Linear,
                    min_filter: wgpu::FilterMode::Linear,
                    mipmap_filter: wgpu::MipmapFilterMode::Linear,
                    ..Default::default()
                })
            })?),
        };
        faults::scoped(device, || {
            let texture = device.create_texture(&wgpu::TextureDescriptor {
                label: Some("desk-compositor smaller copy"),
                size: wgpu::Extent3d {
                    width: layout.size.0,
                    height: layout.size.1,
                    depth_or_array_layers: 1,
                },
                mip_level_count: layout.levels,
                sample_count: 1,
                dimension: wgpu::TextureDimension::D2,
                format: COPIES,
                usage: wgpu::TextureUsages::TEXTURE_BINDING
                    | wgpu::TextureUsages::RENDER_ATTACHMENT,
                view_formats: &[],
            });
            let levels = (0..layout.levels).map(|level| {
                let view = texture.create_view(&wgpu::TextureViewDescriptor {
                    base_mip_level: level,
                    mip_level_count: Some(1),
                    ..Default::default()
                });
                let group = pipelines.texture_group(device, &view, &pipelines.sampler);
                Level { view, group }
            });
            let whole = texture.create_view(&wgpu::TextureViewDescriptor::default());
            Copy {
                layout,
                levels: levels.collect(),
                group: pipelines.texture_group(device, &whole, blend),
                stale: Some([0, 0, layout.texture.0, layout.texture.1]),
                scenes: BTreeSet::new(),
            }
        })
    }

    /// Texture `id` has new pixels in `part`, or anywhere.
    pub fn changed(&mut self, id: TextureId, part: Option<Rect>) {
        let Some(copy) = self.held.get_mut(&id) else {
            return;
        };
        let (w, h) = copy.layout.texture;
        let part = part.map_or([0, 0, w, h], |part| {
            let (min, max) = (part.min(), part.max());
            [min.x as u32, min.y as u32, max.x as u32, max.y as u32]
        });
        copy.stale = Some(copy.stale.map_or(part, |old| {
            let [x0, y0, x1, y1] = part;
            [
                old[0].min(x0),
                old[1].min(y0),
                old[2].max(x1),
                old[3].max(y1),
            ]
        }));
    }

    /// There is no texture `id` any more.
    pub fn remove(&mut self, id: TextureId) {
        self.refused.remove(&id);
        self.held.remove(&id);
    }

    /// What reads the copy of `id`.
    pub fn group(&self, id: TextureId) -> Option<&wgpu::BindGroup> {
        Some(&self.held.get(&id)?.group)
    }

    /// Draw the copies `scene` shows again where they are stale, with the pipeline `halve`. `timed`
    /// is what the first pass writes when it begins. How many passes there were.
    pub fn draw(
        &mut self,
        scene: u64,
        halve: &wgpu::RenderPipeline,
        encoder: &mut wgpu::CommandEncoder,
        textures: &HashMap<TextureId, Registered>,
        mut timed: Option<wgpu::RenderPassTimestampWrites<'_>>,
    ) -> usize {
        let mut passes = 0;
        for (id, copy) in &mut self.held {
            if !copy.scenes.contains(&scene) {
                continue;
            }
            let (Some(source), Some(mut area)) = (textures.get(id), copy.stale.take()) else {
                continue;
            };
            let Layout { texture, size, .. } = copy.layout;
            // Past the texture's edge its last texels are repeated.
            if area[2] >= texture.0 {
                area[2] = size.0 * 2;
            }
            if area[3] >= texture.1 {
                area[3] = size.1 * 2;
            }
            let mut from = &source.group;
            for level in &copy.levels {
                let [x0, y0, x1, y1] = area;
                area = [x0 / 2, y0 / 2, x1.div_ceil(2), y1.div_ceil(2)];
                let mut pass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
                    label: Some("desk-compositor smaller copy"),
                    color_attachments: &[Some(wgpu::RenderPassColorAttachment {
                        view: &level.view,
                        resolve_target: None,
                        depth_slice: None,
                        ops: wgpu::Operations {
                            load: wgpu::LoadOp::Load,
                            store: wgpu::StoreOp::Store,
                        },
                    })],
                    timestamp_writes: timed.take(),
                    ..Default::default()
                });
                pass.set_pipeline(halve);
                pass.set_bind_group(0, from, &[]);
                pass.set_scissor_rect(area[0], area[1], area[2] - area[0], area[3] - area[1]);
                pass.draw(0..3, 0..1);
                drop(pass);
                from = &level.group;
                passes += 1;
            }
        }
        passes
    }
}

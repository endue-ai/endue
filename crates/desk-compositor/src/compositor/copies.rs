//! The smaller copies of textures ([`crate::smaller`], ADR 0424), in textures of the compositor's
//! own: nothing is written to one that may be another process's. A copy is made by the first frame
//! that shows its surface small. Where its texture changed, a frame draws again the levels that it
//! reads, and no others. It is let go once the last frame of no scene shows it: an idle desk draws
//! no more frames, so nothing is kept for a later one.

use std::collections::{BTreeMap, HashMap};

use super::Registered;
use crate::convert::px_in;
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
    /// What changed in the texture since this was drawn.
    stale: Option<Area>,
}

struct Copy {
    layout: Layout,
    levels: Vec<Level>,
    /// What reads all of them.
    group: wgpu::BindGroup,
    /// The scenes whose last frame shows it, and how many of its levels that reads.
    scenes: BTreeMap<u64, usize>,
}

/// Where `area` of a texture that lies in its copy as `layout` says is in the copy's `level`.
fn within([x0, y0, mut x1, mut y1]: Area, layout: &Layout, level: usize) -> Area {
    // Past the texture's edge its last texels are repeated.
    if x1 >= layout.texture.0 {
        x1 = layout.size.0 * 2;
    }
    if y1 >= layout.texture.1 {
        y1 = layout.size.1 * 2;
    }
    let step = 2 << level;
    [x0 / step, y0 / step, x1.div_ceil(step), y1.div_ceil(step)]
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

    /// Have the copy of `id`, as `layout` says, for the frame of `scene`, which reads its first
    /// `levels` there: whether there is one.
    pub fn show(
        &mut self,
        (device, pipelines): (&wgpu::Device, &Pipelines),
        scene: u64,
        id: TextureId,
        (layout, levels): (Layout, usize),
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
        let Some(copy) = self.held.get_mut(&id) else {
            return false;
        };
        let read = copy.scenes.entry(scene).or_default();
        *read = levels.max(*read);
        true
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
                let stale = Some([0, 0, layout.texture.0, layout.texture.1]);
                Level { view, group, stale }
            });
            let whole = texture.create_view(&wgpu::TextureViewDescriptor::default());
            Copy {
                layout,
                levels: levels.collect(),
                group: pipelines.texture_group(device, &whole, blend),
                scenes: BTreeMap::new(),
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
            [min.x, min.y, max.x, max.y].map(px_in)
        });
        let [x0, y0, x1, y1] = part;
        for Level { stale, .. } in &mut copy.levels {
            *stale = Some(stale.map_or(part, |old| {
                [
                    old[0].min(x0),
                    old[1].min(y0),
                    old[2].max(x1),
                    old[3].max(y1),
                ]
            }));
        }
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

    /// Draw the levels `scene` reads again where they are stale, with the pipeline `halve`. `timed`
    /// is what the first pass writes when it begins. How many passes there were, each of one draw.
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
            let (Some(&read), Some(source)) = (copy.scenes.get(&scene), textures.get(id)) else {
                continue;
            };
            let mut from = &source.group;
            // Each is drawn from the one before, which has every change by then.
            for (n, level) in copy.levels.iter_mut().enumerate().take(read) {
                let Some(area) = level.stale.take() else {
                    from = &level.group;
                    continue;
                };
                let area = within(area, &copy.layout, n);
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

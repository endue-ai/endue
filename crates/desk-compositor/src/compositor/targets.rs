//! The targets layers (ADR 0425) and backdrops (ADR 0426) are drawn into, kept from one frame to the
//! next so that a long fade makes no texture a frame. Their sizes are rounded up, and one that is
//! somewhat too large serves too: the bounds of what moves change by a pixel from frame to frame.
//! Scenes are drawn one after another, so they share them. One is let go once the last frame of no
//! scene used it, as the smaller copies are.

use std::collections::BTreeSet;

use crate::faults;
use crate::pipelines::Pipelines;

/// What the sides of a target are multiples of.
const STEP: u32 = 128;

struct Target {
    size: (u32, u32),
    view: wgpu::TextureView,
    group: wgpu::BindGroup,
    /// The scenes whose last frame used it.
    scenes: BTreeSet<u64>,
    /// Whether the frame being drawn has it.
    taken: bool,
}

/// How many targets there are for layers and backdrops
/// ([`Compositor::layer_targets`](super::Compositor)).
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct LayerTargets {
    /// Those the last frame of some scene used.
    pub held: usize,
    /// All that were ever made.
    pub made: u64,
}

/// The targets a compositor holds.
#[derive(Default)]
pub(super) struct Targets {
    held: Vec<Target>,
    made: u64,
    /// The GPU refused one in this frame: no other is asked for.
    refused: bool,
}

impl Targets {
    pub fn count(&self) -> LayerTargets {
        LayerTargets {
            held: self.held.len(),
            made: self.made,
        }
    }

    /// `scene` uses none, until its next frame takes them ([`take`](Self::take)). What one has is
    /// the same until [`trim`](Self::trim).
    pub fn leave(&mut self, scene: u64) {
        self.refused = false;
        for target in &mut self.held {
            target.taken = false;
            target.scenes.remove(&scene);
        }
    }

    /// Let go of the targets no scene uses. Those that stay may be others' by their number.
    pub fn trim(&mut self) {
        self.held.retain(|target| !target.scenes.is_empty());
    }

    /// Have a target of `format`, at least of size `need`, for the frame of `scene`: its number. It
    /// is one that this frame has not taken.
    pub fn take(
        &mut self,
        (device, pipelines): (&wgpu::Device, &Pipelines),
        format: wgpu::TextureFormat,
        scene: u64,
        need: (u32, u32),
    ) -> Option<usize> {
        let most = device.limits().max_texture_dimension_2d;
        let free = (self.held.iter().enumerate()).filter(|(_, target)| !target.taken);
        let sizes = free.map(|(n, target)| (n, target.size));
        let found = match best(sizes, need, most) {
            Some(found) => found,
            None if self.refused => return None,
            None => {
                let size = rounded(need, most);
                let Ok((view, group)) = faults::scoped(device, || {
                    let texture = device.create_texture(&wgpu::TextureDescriptor {
                        label: Some("desk-compositor layer"),
                        size: wgpu::Extent3d {
                            width: size.0,
                            height: size.1,
                            depth_or_array_layers: 1,
                        },
                        mip_level_count: 1,
                        sample_count: 1,
                        dimension: wgpu::TextureDimension::D2,
                        format,
                        usage: wgpu::TextureUsages::TEXTURE_BINDING
                            | wgpu::TextureUsages::RENDER_ATTACHMENT,
                        view_formats: &[],
                    });
                    let view = texture.create_view(&wgpu::TextureViewDescriptor::default());
                    let group = pipelines.texture_group(device, &view, &pipelines.sampler);
                    (view, group)
                }) else {
                    self.refused = true;
                    return None;
                };
                self.made += 1;
                self.held.push(Target {
                    size,
                    view,
                    group,
                    scenes: BTreeSet::new(),
                    taken: false,
                });
                self.held.len() - 1
            }
        };
        let target = self.held.get_mut(found)?;
        target.taken = true;
        target.scenes.insert(scene);
        Some(found)
    }

    /// The frame can [`take`](Self::take) target `n` again: what is drawn into it from here on
    /// comes after all that reads it now.
    pub fn give_back(&mut self, n: usize) {
        if let Some(target) = self.held.get_mut(n) {
            target.taken = false;
        }
    }

    /// What is drawn into target `n`, and what reads it.
    pub fn get(&self, n: usize) -> Option<(&wgpu::TextureView, &wgpu::BindGroup)> {
        self.held.get(n).map(|target| (&target.view, &target.group))
    }
}

/// `need` rounded up, but not past `most`.
fn rounded(need: (u32, u32), most: u32) -> (u32, u32) {
    let side = |texels: u32| texels.next_multiple_of(STEP).min(most.max(texels));
    (side(need.0), side(need.1))
}

fn area((w, h): (u32, u32)) -> u64 {
    u64::from(w) * u64::from(h)
}

/// Which of the free targets, each a number and a size, serves one of size `need`: the smallest it
/// fits in, if that is not more than twice as large as a new one would be.
fn best(
    free: impl Iterator<Item = (usize, (u32, u32))>,
    need: (u32, u32),
    most: u32,
) -> Option<usize> {
    let enough = 2 * area(rounded(need, most));
    let fits = |size: (u32, u32)| size.0 >= need.0 && size.1 >= need.1 && area(size) <= enough;
    let found = free.filter(|(_, size)| fits(*size));
    found.min_by_key(|(_, size)| area(*size)).map(|(n, _)| n)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_targets_sides_are_rounded_up_as_far_as_the_device_goes() {
        for (need, size) in [
            ((1, 1), (128, 128)),
            ((128, 129), (128, 256)),
            ((1000, 640), (1024, 640)),
            ((8190, 8192), (8192, 8192)),
        ] {
            assert_eq!(rounded(need, 8192), size, "{need:?}");
        }
        assert_eq!(rounded((1990, 10), 2000), (2000, 128), "not past it");
    }

    #[test]
    fn the_smallest_that_fits_is_used_unless_it_is_far_too_large() {
        let sizes = [(1024, 1024), (256, 256), (384, 256), (256, 128)];
        let free = || sizes.into_iter().enumerate();
        for (need, found) in [
            ((200, 100), Some(3)),
            ((200, 129), Some(1)),
            ((300, 200), Some(2)),
            ((900, 700), Some(0)),
            // A new one of 512 by 512 is a quarter of what there is.
            ((500, 400), None),
            ((1025, 10), None),
        ] {
            assert_eq!(best(free(), need, 8192), found, "{need:?}");
        }
    }
}

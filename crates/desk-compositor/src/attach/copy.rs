//! The copies of `after-copy` frames: the texture a surface keeps for itself, and the damage the
//! GPU copies into it.

use desk_surface::generated::SurfacePixelRect;

use crate::compositor::Compositor;
use crate::faults::{Given, submit};
use crate::types::Rect;

/// A part of a texture, in its texels.
#[derive(Clone, Copy, Debug, PartialEq)]
pub(super) struct Region {
    x: u32,
    y: u32,
    width: u32,
    height: u32,
}

pub(super) fn whole((width, height): (u32, u32)) -> Region {
    let (x, y) = (0, 0);
    Region {
        x,
        y,
        width,
        height,
    }
}

/// The damage inside the texture; none listed means all of it changed.
pub(super) fn clamp(damage: &[SurfacePixelRect], size: (u32, u32)) -> Vec<Region> {
    let inside = damage.iter().filter_map(|r| {
        let (x, width) = along(r.x, r.width, size.0)?;
        let (y, height) = along(r.y, r.height, size.1)?;
        Some(Region {
            x,
            y,
            width,
            height,
        })
    });
    if damage.is_empty() {
        vec![whole(size)]
    } else {
        inside.collect()
    }
}

/// The part of `len` texels from `at` that a side of `side` has: where it starts, and how long.
fn along(at: u64, len: u64, side: u32) -> Option<(u32, u32)> {
    let start = u32::try_from(at).ok()?;
    let room = side.checked_sub(start)?;
    let len = u32::try_from(len).map_or(room, |len| len.min(room));
    (len > 0).then_some((start, len))
}

/// What holds all of `regions`.
pub(super) fn bounds(regions: &[Region]) -> Option<Rect> {
    let rects = regions.iter().map(|r| {
        let [x, y, width, height] = [r.x, r.y, r.width, r.height].map(|texels| texels as f32);
        Rect::new(x, y, width, height)
    });
    rects.reduce(|a, b| a.union(&b))
}

pub(super) fn own_texture(
    device: &wgpu::Device,
    size: (u32, u32),
    format: wgpu::TextureFormat,
) -> wgpu::Texture {
    device.create_texture(&wgpu::TextureDescriptor {
        label: Some("desk-compositor surface frame"),
        size: wgpu::Extent3d {
            width: size.0.max(1),
            height: size.1.max(1),
            depth_or_array_layers: 1,
        },
        mip_level_count: 1,
        sample_count: 1,
        dimension: wgpu::TextureDimension::D2,
        format,
        usage: wgpu::TextureUsages::TEXTURE_BINDING
            | wgpu::TextureUsages::COPY_DST
            | wgpu::TextureUsages::COPY_SRC,
        view_formats: &[],
    })
}

/// Have the GPU copy `regions` of `source` into `own`: the texels, and the copy to wait for.
pub(super) fn copy(
    compositor: &Compositor,
    source: &wgpu::Texture,
    own: &wgpu::Texture,
    regions: &[Region],
) -> (u64, Option<Given>) {
    if regions.is_empty() {
        return (0, None);
    }
    let device = compositor.device();
    let mut encoder = device.create_command_encoder(&wgpu::CommandEncoderDescriptor {
        label: Some("desk-compositor attach"),
    });
    let mut copied = 0;
    for r in regions {
        let origin = wgpu::Origin3d {
            x: r.x,
            y: r.y,
            z: 0,
        };
        let at = |texture| wgpu::TexelCopyTextureInfo {
            texture,
            mip_level: 0,
            origin,
            aspect: wgpu::TextureAspect::All,
        };
        let extent = wgpu::Extent3d {
            width: r.width,
            height: r.height,
            depth_or_array_layers: 1,
        };
        encoder.copy_texture_to_texture(at(source), at(own), extent);
        copied += u64::from(r.width) * u64::from(r.height);
    }
    let (queue, health) = (compositor.queue(), compositor.health());
    let given = submit(device, queue, encoder.finish(), health);
    (copied, Some(given))
}

#[cfg(test)]
mod tests {
    use super::{Rect, Region, SurfacePixelRect, bounds, clamp, whole};

    fn region(x: u32, y: u32, width: u32, height: u32) -> Region {
        Region {
            x,
            y,
            width,
            height,
        }
    }

    fn rect(x: u64, y: u64, width: u64, height: u64) -> SurfacePixelRect {
        SurfacePixelRect {
            x,
            y,
            width,
            height,
        }
    }

    #[test]
    fn damage_is_kept_inside_the_texture_and_none_means_all() {
        assert_eq!(clamp(&[], (8, 4)), vec![whole((8, 4))]);
        assert_eq!(
            clamp(&[rect(6, 2, 10, 10), rect(9, 0, 1, 1)], (8, 4)),
            vec![region(6, 2, 2, 2)]
        );
        assert_eq!(clamp(&[rect(0, 0, 0, 3)], (8, 4)), vec![]);
    }

    #[test]
    fn damage_past_32_bits_is_not_wrapped_into_the_texture() {
        let past = 1 << 32;
        assert_eq!(clamp(&[rect(past, 0, 1, 1)], (8, 4)), vec![]);
        assert_eq!(clamp(&[rect(8, 0, 1, 1)], (8, 4)), vec![]);
        assert_eq!(
            clamp(&[rect(2, 1, past + 1, u64::MAX)], (8, 4)),
            vec![region(2, 1, 6, 3)]
        );
    }

    #[test]
    fn what_holds_the_damage_holds_all_of_it() {
        let damage = [region(6, 2, 2, 2), region(1, 3, 2, 4)];
        assert_eq!(bounds(&damage), Some(Rect::new(1.0, 2.0, 7.0, 5.0)));
        assert_eq!(bounds(&[]), None);
    }
}

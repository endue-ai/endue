//! The copies of `after-copy` frames: the texture a surface keeps for itself, and the damage the
//! GPU copies into it.

use desk_surface::generated::SurfacePixelRect;

use crate::compositor::Compositor;
use crate::faults::{Given, submit};
use crate::types::Rect;

pub(super) fn whole(size: (u32, u32)) -> SurfacePixelRect {
    SurfacePixelRect {
        x: 0,
        y: 0,
        width: u64::from(size.0),
        height: u64::from(size.1),
    }
}

/// The damage inside the texture; none listed means all of it changed.
pub(super) fn clamp(damage: &[SurfacePixelRect], size: (u32, u32)) -> Vec<SurfacePixelRect> {
    let (w, h) = (u64::from(size.0), u64::from(size.1));
    let inside: Vec<_> = damage
        .iter()
        .filter(|r| r.x < w && r.y < h)
        .map(|r| SurfacePixelRect {
            x: r.x,
            y: r.y,
            width: r.width.min(w - r.x),
            height: r.height.min(h - r.y),
        })
        .filter(|r| r.width > 0 && r.height > 0)
        .collect();
    if damage.is_empty() {
        vec![whole(size)]
    } else {
        inside
    }
}

/// What holds all of `regions`.
pub(super) fn bounds(regions: &[SurfacePixelRect]) -> Option<Rect> {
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
    regions: &[SurfacePixelRect],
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
            x: r.x as u32,
            y: r.y as u32,
            z: 0,
        };
        let at = |texture| wgpu::TexelCopyTextureInfo {
            texture,
            mip_level: 0,
            origin,
            aspect: wgpu::TextureAspect::All,
        };
        let extent = wgpu::Extent3d {
            width: r.width as u32,
            height: r.height as u32,
            depth_or_array_layers: 1,
        };
        encoder.copy_texture_to_texture(at(source), at(own), extent);
        copied += r.width * r.height;
    }
    let (queue, health) = (compositor.queue(), compositor.health());
    let given = submit(device, queue, encoder.finish(), health);
    (copied, Some(given))
}

#[cfg(test)]
mod tests {
    use super::{Rect, SurfacePixelRect, bounds, clamp, whole};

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
            vec![rect(6, 2, 2, 2)]
        );
        assert_eq!(clamp(&[rect(0, 0, 0, 3)], (8, 4)), vec![]);
    }

    #[test]
    fn what_holds_the_damage_holds_all_of_it() {
        let damage = [rect(6, 2, 2, 2), rect(1, 3, 2, 4)];
        assert_eq!(bounds(&damage), Some(Rect::new(1.0, 2.0, 7.0, 5.0)));
        assert_eq!(bounds(&[]), None);
    }
}

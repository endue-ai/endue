//! How a texture lies in its smaller copy, and which part of it a surface reads (#906, ADR 0424).
//! A surface drawn at two or more of its texture's texels a pixel is read from a copy halved until
//! a pixel takes in all of them: one bilinear read of the texture itself skips some, and a line
//! comes and goes as it moves. `compositor/copies.rs` draws the copies.
//!
//! A copy is one texture with a level for each halving, the first at half the size. Each level is
//! exactly half the one before: the first is rounded up to allow it, and past the texture's edge it
//! repeats the last texels.

use crate::camera::Camera;
use crate::convert::px_in;
use crate::types::Rect;
use glam::{Mat4, Vec2};

/// The texels along a pixel's side from which a surface is read from a copy: two, less float error.
const FROM: f32 = 2.0 - 1.0 / 16.0;
/// The most levels: the last is a sixteenth of the size.
const LEVELS: u32 = 4;

/// How many texels lie along a pixel's side in the middle of `rect`, which shows the `uv` part of
/// a texture of `texture` texels, if a copy is read there and the camera shows any of it. Where
/// the two sides differ (a surface turned away), the root of what the pixel takes in.
pub(crate) fn texels(
    camera: &Camera,
    world: &Mat4,
    rect: Rect,
    uv: Rect,
    texture: (u32, u32),
) -> Option<f32> {
    let middle = (rect.min() + rect.max()) / 2.0;
    let here = camera.project(world, middle)?;
    let across = camera.project(world, middle + Vec2::X)? - here;
    let down = camera.project(world, middle + Vec2::Y)? - here;
    let pixels = across.perp_dot(down).abs() * rect.width * rect.height;
    let texels = uv.width * texture.0 as f32 * uv.height * texture.1 as f32;
    let along = (texels / pixels).sqrt();
    let shown = || camera.screen_bounds(world, &rect).is_some();
    (along.is_finite() && along >= FROM && shown()).then_some(along)
}

/// How a texture lies in its copy.
#[derive(Clone, Copy, Debug, PartialEq)]
pub(crate) struct Layout {
    /// The texture's size.
    pub texture: (u32, u32),
    /// The first level's.
    pub size: (u32, u32),
    pub levels: u32,
}

impl Layout {
    /// For a texture of `texture` texels; `None` for one that cannot be halved.
    pub fn of(texture: (u32, u32)) -> Option<Layout> {
        let least = texture.0.min(texture.1) / 2;
        let levels = LEVELS.min(least.checked_ilog2()? + 1);
        let half = |texels: u32| texels.div_ceil(2).next_multiple_of(1 << (levels - 1));
        Some(Layout {
            texture,
            size: (half(texture.0), half(texture.1)),
            levels,
        })
    }

    /// The level read where `texels` lie along a pixel's side, between two where it falls between:
    /// the one with as many texels as pixels.
    pub fn level(&self, texels: f32) -> f32 {
        (texels.log2() - 1.0).clamp(0.0, (self.levels - 1) as f32)
    }

    /// The part `uv` of the texture, in the copy.
    pub fn uv(&self, uv: Rect) -> Rect {
        let x = self.texture.0 as f32 / (2 * self.size.0) as f32;
        let y = self.texture.1 as f32 / (2 * self.size.1) as f32;
        Rect::new(uv.x * x, uv.y * y, uv.width * x, uv.height * y)
    }

    /// Where the copy may be read at `level` for the part `uv` of the texture, so that nothing
    /// beside a cut shows (ADR 0209); `None` where no texel of the level is wholly in the part.
    pub fn inside(&self, uv: Rect, level: f32) -> Option<Rect> {
        let step = (2 << px_in(level.ceil())) as f32;
        let (min, max) = (uv.min(), uv.max());
        let x = along((min.x, max.x), self.texture.0, self.size.0, step)?;
        let y = along((min.y, max.y), self.texture.1, self.size.1, step)?;
        Some(Rect::from_corners(Vec2::new(x.0, y.0), Vec2::new(x.1, y.1)))
    }
}

/// [`Layout::inside`] along one side: `step` of the texture's texels make one of the level's, and
/// nothing is beside the texture's own edges.
fn along((from, to): (f32, f32), texels: u32, size: u32, step: f32) -> Option<(f32, f32)> {
    /// Float error, in texels.
    const SLACK: f32 = 1e-2;
    let texels = texels as f32;
    let (from, to) = (from * texels, to * texels);
    let first = if from <= SLACK {
        0.0
    } else {
        ((from - SLACK) / step).ceil() * step + step / 2.0
    };
    let last = if to >= texels - SLACK {
        texels
    } else {
        ((to + SLACK) / step).floor() * step - step / 2.0
    };
    let whole = (2 * size) as f32;
    (first <= last).then_some((first / whole, last / whole))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::camera::Projection;
    use glam::Vec3;

    #[test]
    fn each_level_is_exactly_half_the_one_before() {
        for (texture, size, levels) in [
            ((2560, 1600), (1280, 800), 4),
            ((960, 600), (480, 304), 4),
            ((203, 117), (104, 64), 4),
            ((9, 7), (6, 4), 2),
            ((3, 2), (2, 1), 1),
            ((4000, 2), (2000, 1), 1),
        ] {
            let layout = Layout::of(texture).unwrap();
            assert_eq!((layout.size, layout.levels), (size, levels), "{texture:?}");
            assert!(size.0 * 2 >= texture.0 && size.1 * 2 >= texture.1);
            let step = 1 << (levels - 1);
            assert_eq!((size.0 % step, size.1 % step), (0, 0), "{texture:?}");
        }
        for texture in [(1, 1), (1, 900), (0, 0)] {
            assert_eq!(Layout::of(texture), None, "{texture:?} cannot be halved");
        }
    }

    #[test]
    fn the_level_is_the_one_with_as_many_texels_as_pixels() {
        let layout = Layout::of((2560, 1600)).unwrap();
        for (texels, level) in [
            (FROM, 0.0),
            (2.0, 0.0),
            (4.0, 1.0),
            (8.0, 2.0),
            (16.0, 3.0),
            (99.0, 3.0),
        ] {
            assert_eq!(layout.level(texels), level, "{texels}");
        }
        let between = layout.level(3.0);
        assert!(between > 0.5 && between < 0.6, "{between}");
    }

    #[test]
    fn a_cut_is_read_from_whole_texels_inside_it() {
        let layout = Layout::of((256, 128)).unwrap();
        assert_eq!((layout.size, layout.levels), ((128, 64), 4));
        let all = layout.inside(Rect::UNIT, 3.0).unwrap();
        assert_eq!(all, Rect::UNIT, "nothing is beside the texture's edges");
        // Texels 33 to 101 and 0 to 64. At level 1 a texel is 4 of them: the first whole one is 36
        // to 40, the last 96 to 100, and their middles are at 38 and 98.
        let cut = Rect::new(33.0 / 256.0, 0.0, 68.0 / 256.0, 0.5);
        let inside = layout.inside(cut, 1.0).unwrap();
        let x = (inside.min().x * 256.0, inside.max().x * 256.0);
        assert!((x.0 - 38.0).abs() < 1e-3 && (x.1 - 98.0).abs() < 1e-3);
        assert_eq!((inside.min().y, inside.max().y * 128.0), (0.0, 62.0));
        // Between two levels, it is clear at the coarser one.
        assert_eq!(layout.inside(cut, 0.3), layout.inside(cut, 1.0));
        let small = Rect::new(33.0 / 256.0, 0.0, 5.0 / 256.0, 1.0);
        assert!(layout.inside(small, 0.0).is_some());
        assert_eq!(layout.inside(small, 2.0), None, "no texel of 8 is in it");
    }

    #[test]
    fn the_texels_along_a_pixel_are_those_it_takes_in() {
        let camera = Camera::new(Projection::Orthographic, (640, 400));
        let rect = Rect::new(0.0, 0.0, 400.0, 300.0);
        let at = |world: Mat4, texture| texels(&camera, &world, rect, Rect::UNIT, texture);
        assert_eq!(at(Mat4::IDENTITY, (400, 300)), None, "one texel a pixel");
        assert_eq!(at(Mat4::IDENTITY, (760, 570)), None, "1.9 texels a pixel");
        let double = at(Mat4::IDENTITY, (800, 600)).unwrap();
        assert!((double - 2.0).abs() < 1e-2, "{double}");
        let third = Mat4::from_scale(Vec3::new(0.5, 0.5, 1.0)) * Mat4::from_rotation_z(0.4);
        let turned = at(third, (600, 450)).unwrap();
        assert!((turned - 3.0).abs() < 1e-2, "{turned}");
        let away = Mat4::from_translation(Vec3::new(900.0, 0.0, 0.0));
        assert_eq!(at(away, (800, 600)), None, "outside the frame");
        let edge_on = Mat4::from_scale(Vec3::new(0.0, 1.0, 1.0));
        assert_eq!(at(edge_on, (800, 600)), None, "no pixels at all");
    }
}

//! How close a surface drawn small is to its texture, as numbers (#906): the texture of small text
//! and one-pixel lines, the area average of it that the frame should show, and how much the
//! brightness of a piece of it changes while it is panned.

pub mod frames;

use crate::support::{FORMAT, compositor};
use desk_compositor::glam::{Mat4, Vec2, Vec3};
use desk_compositor::headless::{Headless, Target};
use desk_compositor::stage::PERSPECTIVE;
use desk_compositor::*;

/// The texture's size.
pub const TEXTURE: (u32, u32) = (960, 600);
/// How many points each texel is taken as, along each side, for the area average.
const POINTS: u32 = 8;
/// The side of a piece whose brightness is followed, in the frame's pixels.
const PIECE: u32 = 4;

/// A page of small text with one-pixel lines: across, down and aslant.
pub fn page(gpu: &Headless) -> Vec<u8> {
    let (w, h) = (TEXTURE.0 as f32, TEXTURE.1 as f32);
    let mut scene = Scene::new(TEXTURE.0, TEXTURE.1);
    scene.set_wallpaper(Wallpaper::Solid(Color::rgba8(250, 250, 252, 255)));
    let root = scene.root();
    let ink = Color::rgba8(24, 24, 32, 255);
    let words = "The quick brown fox jumps over the lazy dog, and 0123456789 packs my box. ";
    for (row, y) in (12..TEXTURE.1 - 180).step_by(18).enumerate() {
        let style = TextStyle {
            size: [11.0, 12.0, 13.0][row % 3],
            color: ink,
            ..TextStyle::default()
        };
        let at = Rect::new(16.0, y as f32, w - 32.0, 16.0);
        let line = TextNode::new(at, &words.repeat(3)[row % 9..], style);
        scene.insert(root, line).unwrap();
    }
    for n in 0..40 {
        let n = n as f32;
        let across = Rect::new(16.0, h - 160.0 + n * 3.0, w / 4.0, 1.0);
        let down = Rect::new(w / 4.0 + 40.0 + n * 5.0, h - 160.0, 1.0, 130.0);
        for line in [across, down] {
            scene.insert(root, RectNode::new(line, ink)).unwrap();
        }
    }
    let aslant =
        Mat4::from_translation(Vec3::new(w * 0.6, h - 160.0, 0.0)) * Mat4::from_rotation_z(0.35);
    let aslant = GroupNode {
        transform: aslant,
        ..GroupNode::default()
    };
    let aslant = scene.insert(root, aslant).unwrap();
    for n in 0..20 {
        let line = Rect::new(0.0, n as f32 * 5.0 - 30.0, 300.0, 1.0);
        scene.insert(aslant, RectNode::new(line, ink)).unwrap();
    }
    let target = Target::new(&gpu.device, TEXTURE, FORMAT);
    compositor(gpu).render(&scene, &target.view, TEXTURE);
    target.read_rgba(&gpu.device, &gpu.queue).expect("readback")
}

/// Where a surface of [`TEXTURE`]'s size is in the frame: its group's transform, and how far the
/// eye is when it is seen through the spread's lens.
#[derive(Clone, Copy)]
pub struct Placed {
    pub world: Mat4,
    pub eye: Option<f32>,
    pub viewport: (u32, u32),
}

impl Placed {
    /// Scaled by `scale` and moved by `at`.
    pub fn flat(scale: f32, at: Vec2, viewport: (u32, u32)) -> Placed {
        Placed {
            world: Mat4::from_translation(at.extend(0.0))
                * Mat4::from_scale(Vec3::new(scale, scale, 1.0)),
            eye: None,
            viewport,
        }
    }

    /// In a pose of the spread, on a stage of `scale` device pixels to one of the app's.
    pub fn posed(pose: Mat4, scale: f32, app: (f32, f32)) -> Placed {
        Placed {
            world: stage::stage_transform(scale, app) * pose,
            eye: Some(PERSPECTIVE * scale),
            viewport: ((app.0 * scale) as u32, (app.1 * scale) as u32),
        }
    }

    /// The frame's pixel that shows the texture's point `at`.
    pub fn pixel(&self, at: Vec2) -> Vec2 {
        let p = self.world.transform_point3(at.extend(0.0));
        let Some(eye) = self.eye else {
            return p.truncate();
        };
        let middle = Vec2::new(self.viewport.0 as f32, self.viewport.1 as f32) / 2.0;
        middle + (p.truncate() - middle) * (eye / (eye + p.z))
    }

    /// The scene that shows `node` here.
    pub fn scene(&self, node: impl Into<Node>) -> Scene {
        let mut scene = Scene::new(self.viewport.0, self.viewport.1);
        scene.set_wallpaper(Wallpaper::Solid(Color::rgba8(250, 250, 252, 255)));
        if let Some(eye) = self.eye {
            let fov_y = 2.0 * (self.viewport.1 as f32 / 2.0 / eye).atan();
            scene.set_projection(Projection::Perspective { fov_y });
        }
        let group = GroupNode {
            transform: self.world,
            ..GroupNode::default()
        };
        let group = scene.insert(scene.root(), group).unwrap();
        scene.insert(group, node).unwrap();
        scene
    }

    /// The area average of `page` in each pixel at least two inside the surface's edge.
    pub fn average(&self, page: &[u8]) -> Vec<Option<[f32; 3]>> {
        let (w, h) = (self.viewport.0 as usize, self.viewport.1 as usize);
        let mut sums = vec![([0.0_f64; 3], 0_u32); w * h];
        let step = 1.0 / POINTS as f32;
        for (n, texel) in page.as_chunks::<4>().0.iter().enumerate() {
            let x = (n as u32 % TEXTURE.0) as f32;
            let y = (n as u32 / TEXTURE.0) as f32;
            for (i, j) in (0..POINTS).flat_map(|i| (0..POINTS).map(move |j| (i, j))) {
                let inside = (Vec2::new(i as f32, j as f32) + 0.5) * step;
                let at = self.pixel(Vec2::new(x, y) + inside).floor();
                if at.x < 0.0 || at.y < 0.0 || at.x >= w as f32 || at.y >= h as f32 {
                    continue;
                }
                let (sum, count) = &mut sums[at.y as usize * w + at.x as usize];
                for (s, c) in sum.iter_mut().zip(texel) {
                    *s += f64::from(*c);
                }
                *count += 1;
            }
        }
        let shown = |x: usize, y: usize| x < w && y < h && sums[y * w + x].1 > 0;
        let inside = |x: usize, y: usize| {
            x >= 2 && y >= 2 && (y - 2..=y + 2).all(|y| (x - 2..=x + 2).all(|x| shown(x, y)))
        };
        (0..w * h)
            .map(|n| {
                let (sum, count) = sums[n];
                inside(n % w, n / w).then(|| sum.map(|s| (s / f64::from(count)) as f32))
            })
            .collect()
    }
}

/// The root mean square difference of `frame` from `average`, 0 to 255, where there is one.
pub fn error(frame: &[u8], average: &[Option<[f32; 3]>]) -> f64 {
    let (mut sum, mut count) = (0.0, 0_u32);
    for (px, average) in frame.as_chunks::<4>().0.iter().zip(average) {
        for (a, b) in px.iter().zip(average.iter().flatten()) {
            sum += (f64::from(*a) - f64::from(*b)).powi(2);
            count += 1;
        }
    }
    assert!(count > 100_000, "{count} values compared");
    (sum / f64::from(count)).sqrt()
}

/// The sum of a frame's brightness over any rectangle, with the part of each pixel at its edges.
struct Brightness {
    width: usize,
    height: usize,
    /// The sum over what is above and left of each pixel's corner.
    sums: Vec<f64>,
}

impl Brightness {
    fn of(frame: &[u8], (w, h): (u32, u32)) -> Brightness {
        let (width, height) = (w as usize + 1, h as usize + 1);
        let mut sums = vec![0.0; width * height];
        for (n, px) in frame.as_chunks::<4>().0.iter().enumerate() {
            let (x, y) = (n % w as usize, n / w as usize);
            let [r, g, b, _] = px.map(f64::from);
            let here = 0.2126 * r + 0.7152 * g + 0.0722 * b;
            sums[(y + 1) * width + x + 1] =
                here + sums[y * width + x + 1] + sums[(y + 1) * width + x] - sums[y * width + x];
        }
        Brightness {
            width,
            height,
            sums,
        }
    }

    fn corner(&self, at: Vec2) -> f64 {
        let (x, y) = (at.x.floor(), at.y.floor());
        let (fx, fy) = (f64::from(at.x - x), f64::from(at.y - y));
        let sum = |x: usize, y: usize| {
            self.sums[y.min(self.height - 1) * self.width + x.min(self.width - 1)]
        };
        let (x, y) = (x as usize, y as usize);
        let top = sum(x, y) * (1.0 - fx) + sum(x + 1, y) * fx;
        let bottom = sum(x, y + 1) * (1.0 - fx) + sum(x + 1, y + 1) * fx;
        top * (1.0 - fy) + bottom * fy
    }

    /// The mean over the square of `side` pixels at `at`.
    fn mean(&self, at: Vec2, side: f32) -> f64 {
        let (right, down) = (Vec2::new(side, 0.0), Vec2::new(0.0, side));
        let sum = self.corner(at + right + down) - self.corner(at + right) - self.corner(at + down)
            + self.corner(at);
        sum / f64::from(side * side)
    }
}

/// How much a piece of the surface changes its brightness from one frame to the next while the
/// surface is panned: the root mean square over every piece and every two frames, 0 to 255. Each
/// frame comes with where the surface's top left is in it; a piece moves with the surface.
pub fn shimmer(frames: &[(Vec2, Vec<u8>)], viewport: (u32, u32), shown: (f32, f32)) -> f64 {
    let edge = 2 * PIECE;
    let pieces: Vec<Vec2> = (edge..shown.1 as u32 - edge - PIECE)
        .step_by(PIECE as usize)
        .flat_map(|y| {
            (edge..shown.0 as u32 - edge - PIECE)
                .step_by(PIECE as usize)
                .map(move |x| Vec2::new(x as f32, y as f32))
        })
        .collect();
    let means: Vec<Vec<f64>> = frames
        .iter()
        .map(|(at, frame)| {
            let brightness = Brightness::of(frame, viewport);
            let means = pieces
                .iter()
                .map(|p| brightness.mean(*at + *p, PIECE as f32));
            means.collect()
        })
        .collect();
    let changes = means
        .windows(2)
        .flat_map(|two| two[0].iter().zip(&two[1]).map(|(a, b)| (a - b).powi(2)));
    let count = (frames.len() - 1) * pieces.len();
    (changes.sum::<f64>() / count as f64).sqrt()
}

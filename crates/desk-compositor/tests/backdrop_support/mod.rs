//! What `tests/backdrop.rs` draws, and the blur it holds a backdrop to: a Gaussian on the CPU.

use desk_compositor::glam::Vec2;
use desk_compositor::headless::{Headless, upload_rgba};
use desk_compositor::*;

use crate::layers_support::{draw, faded, with_page};
use crate::support::{SIZE, checker, compositor};

/// The most a blurred pixel may be off in one channel, of 255.
pub const MOST: f64 = 4.0;

const BEHIND: TextureId = TextureId(7);

/// The whole frame.
pub const WHOLE: Rect = Rect {
    x: 0.0,
    y: 0.0,
    width: SIZE.0 as f32,
    height: SIZE.1 as f32,
};

/// A frame's pixels, premultiplied, 0 to 255.
pub type Picture = Vec<[f64; 4]>;

pub fn picture(rgba: &[u8]) -> Picture {
    let pixels = rgba.as_chunks::<4>().0.iter();
    pixels.map(|pixel| pixel.map(f64::from)).collect()
}

/// `picture` blurred by a Gaussian of standard deviation `sigma` pixels, as a frame of `size` is:
/// past its edges, its edge pixels are repeated.
pub fn blurred(picture: &Picture, (w, h): (u32, u32), sigma: f64) -> Picture {
    let reach = (5.0 * sigma).ceil() as i64;
    let weights: Vec<f64> = (-reach..=reach)
        .map(|n| (-(n * n) as f64 / (2.0 * sigma * sigma)).exp())
        .collect();
    let sum: f64 = weights.iter().sum();
    let (w, h) = (i64::from(w), i64::from(h));
    let along = |from: &Picture, (dx, dy): (i64, i64)| -> Picture {
        let pixels = (0..h).flat_map(|y| (0..w).map(move |x| (x, y)));
        let pixel = |(x, y): (i64, i64)| {
            let mut total = [0.0; 4];
            for (n, weight) in (-reach..=reach).zip(&weights) {
                let at = ((x + n * dx).clamp(0, w - 1), (y + n * dy).clamp(0, h - 1));
                let read = from[(at.1 * w + at.0) as usize];
                for (total, read) in total.iter_mut().zip(read) {
                    *total += read * weight / sum;
                }
            }
            total
        };
        pixels.map(pixel).collect()
    };
    along(&along(picture, (1, 0)), (0, 1))
}

/// A rounded box on the screen.
#[derive(Clone, Copy)]
pub struct Card {
    pub rect: Rect,
    pub radius: f32,
    /// Which corners take it.
    pub corners: Corners,
}

impl Card {
    /// How much of the pixel at `x`, `y` it covers, as the compositor's shapes are antialiased.
    pub fn coverage(&self, x: u32, y: u32) -> f64 {
        let at = Vec2::new(x as f32 + 0.5, y as f32 + 0.5);
        let (min, max) = (self.rect.min(), self.rect.max());
        let (middle, half) = ((min + max) / 2.0, (max - min) / 2.0);
        let round = match (at.x > middle.x, at.y > middle.y) {
            (false, false) => self.corners.top_left,
            (true, false) => self.corners.top_right,
            (true, true) => self.corners.bottom_right,
            (false, true) => self.corners.bottom_left,
        };
        let r = if round {
            self.radius.min(half.x).min(half.y)
        } else {
            0.0
        };
        let q = (at - middle).abs() - half + Vec2::splat(r);
        let d = q.max(Vec2::ZERO).length() + q.x.max(q.y).min(0.0) - r;
        f64::from((0.5 - d).clamp(0.0, 1.0))
    }
}

/// Assert that `got` is `sharp` with `card` over it, which shows `sharp` blurred by `sigma` pixels
/// and is only in `clip`. Outside the card it is `sharp` itself. How far off it is, at most.
pub fn assert_blurred(
    name: &str,
    size: (u32, u32),
    (sharp, got): (&[u8], &[u8]),
    (card, sigma, clip): (Card, f64, Rect),
) {
    let sharp = picture(sharp);
    let soft = blurred(&sharp, size, sigma);
    let mut worst = (0.0, 0, 0);
    let (mut covered, mut changed) = (0, 0.0f64);
    for (i, got) in picture(got).iter().enumerate() {
        let (x, y) = (i as u32 % size.0, i as u32 / size.0);
        let inside = clip.contains(Vec2::new(x as f32 + 0.5, y as f32 + 0.5));
        let coverage = if inside { card.coverage(x, y) } else { 0.0 };
        if coverage == 0.0 {
            assert_eq!(*got, sharp[i], "{name}: sharp at {x}, {y}");
            continue;
        }
        covered += 1;
        let over = 1.0 - soft[i][3] / 255.0 * coverage;
        for ((got, sharp), soft) in got.iter().zip(sharp[i]).zip(soft[i]) {
            let off = (got - (soft * coverage + sharp * over)).abs();
            changed = changed.max((got - sharp).abs());
            if off > worst.0 {
                worst = (off, x, y);
            }
        }
    }
    let (off, x, y) = worst;
    eprintln!("{name}: at most {off:.2} off, at {x}, {y}; {covered} pixels, {changed:.0} changed");
    assert!(covered > 0 && changed > 8.0, "{name}: nothing is blurred");
    assert!(off <= MOST, "{name}: {off:.2} off at {x}, {y}");
}

/// A compositor with a checkerboard of `cell` pixels, the size of the frame, in two strong colours.
pub fn over_checks(gpu: &Headless, cell: u32) -> Compositor {
    let mut compositor = compositor(gpu);
    let checks = checker(SIZE, cell, [250, 210, 40, 255], [20, 40, 160, 255]);
    let checks = upload_rgba(&gpu.device, &gpu.queue, SIZE, &checks);
    compositor.register_texture(BEHIND, &checks);
    compositor
}

/// A scene with that checkerboard all over it.
pub fn checks() -> Scene {
    let mut scene = Scene::new(SIZE.0, SIZE.1);
    let behind = SurfaceNode::new(WHOLE, BEHIND);
    scene.insert(scene.root(), behind).unwrap();
    scene
}

/// A rounded box with no fill, only a blur of what is behind it.
pub fn glass(rect: Rect, radius: f32, backdrop: f32) -> RectNode {
    RectNode {
        radius,
        backdrop,
        ..RectNode::new(rect, Color::TRANSPARENT)
    }
}

/// Assert that a fading group in which something is blurred is drawn as it is alone over nothing,
/// where no layer takes part in it, and then at its opacity over the checkerboard.
pub fn assert_alone(
    gpu: &Headless,
    name: &str,
    opacity: f32,
    (layers, backdrops): (usize, usize),
    case: &dyn Fn(&mut Scene, GroupNode),
) {
    let mut compositor = with_page(gpu);
    let checks = checker(SIZE, 16, [250, 210, 40, 255], [20, 40, 160, 255]);
    let checks = upload_rgba(&gpu.device, &gpu.queue, SIZE, &checks);
    compositor.register_texture(TextureId(9), &checks);
    let mut scene = Scene::new(SIZE.0, SIZE.1);
    scene.set_wallpaper(Wallpaper::Solid(Color::TRANSPARENT));
    case(&mut scene, faded(1.0));
    let (stats, alone) = draw(gpu, &mut with_page(gpu), &scene);
    assert_eq!(
        (stats.layers, stats.backdrops),
        (layers - 1, backdrops),
        "{name}"
    );
    let frame = |compositor: &mut Compositor, opacity: f32| {
        let mut scene = Scene::new(SIZE.0, SIZE.1);
        let whole = SurfaceNode::new(WHOLE, TextureId(9));
        scene.insert(scene.root(), whole).unwrap();
        case(&mut scene, faded(opacity));
        draw(gpu, compositor, &scene)
    };
    let (_, behind) = frame(&mut compositor, 0.0);
    let (stats, got) = frame(&mut compositor, opacity);
    assert_eq!(
        (stats.layers, stats.backdrops),
        (layers, backdrops),
        "{name}"
    );
    let (alone, behind, got) = (picture(&alone), picture(&behind), picture(&got));
    let o = f64::from(opacity);
    let mut worst = (0.0, 0);
    for (i, ((alone, behind), got)) in alone.iter().zip(&behind).zip(&got).enumerate() {
        let through = 1.0 - alone[3] / 255.0 * o;
        for ((alone, behind), got) in alone.iter().zip(behind).zip(got) {
            let off = (got - (alone * o + behind * through)).abs();
            worst = if off > worst.0 { (off, i) } else { worst };
        }
    }
    let at = (worst.1 as u32 % SIZE.0, worst.1 as u32 / SIZE.0);
    eprintln!("{name}: at most {:.2} off, at {at:?}", worst.0);
    assert!(worst.0 <= 3.0, "{name}: {:.2} off at {at:?}", worst.0);
}

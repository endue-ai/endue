//! What a rectangle is held to in `tests/shapes.rs`: its picture worked out on the CPU, from what a
//! shadow, a stroke, a corner and a gradient are, and not from how the shader draws them.

use desk_compositor::glam::{DVec2, Mat4, Vec3};
use desk_compositor::headless::Headless;
use desk_compositor::*;

use crate::support::{SIZE, render};

/// The most a channel may be off, of 255: the shadow, what is over it and the frame are each rounded
/// to 8 bits.
const MOST: f64 = 2.0;

pub const BACK: Color = Color::new(0.25, 0.5, 0.75, 1.0);

/// A colour, premultiplied.
type Paint = [f64; 4];

fn paint(c: Color) -> Paint {
    let [r, g, b, a] = [c.r, c.g, c.b, c.a].map(f64::from);
    [r * a, g * a, b * a, a]
}

fn mix(a: Paint, b: Paint, t: f64) -> Paint {
    std::array::from_fn(|i| a[i] + (b[i] - a[i]) * t)
}

fn over(top: Paint, under: Paint) -> Paint {
    std::array::from_fn(|i| top[i] + under[i] * (1.0 - top[3]))
}

/// How far `at` is outside `rect`, whose `corners` are rounded by `radius`: below 0 inside it.
fn distance(rect: Rect, radius: f32, corners: Corners, at: DVec2) -> f64 {
    let (min, max) = (rect.min().as_dvec2(), rect.max().as_dvec2());
    let (middle, half) = ((min + max) / 2.0, (max - min) / 2.0);
    let round = match (at.x > middle.x, at.y > middle.y) {
        (false, false) => corners.top_left,
        (true, false) => corners.top_right,
        (true, true) => corners.bottom_right,
        (false, true) => corners.bottom_left,
    };
    let radius = f64::from(radius).max(0.0).min(half.x).min(half.y);
    let radius = if round { radius } else { 0.0 };
    let q = (at - middle).abs() - half + DVec2::splat(radius);
    q.max(DVec2::ZERO).length() + q.max_element().min(0.0) - radius
}

/// The colour of `fill` at `at` in `rect`. As in CSS, a gradient has its first colour at the corner
/// its angle points away from, its second at the one it points to, and lines of one colour across.
fn colour(fill: Fill, rect: Rect, at: DVec2) -> Paint {
    let Gradient { from, to, angle } = match fill {
        Fill::Solid(color) => return paint(color),
        Fill::Linear(gradient) => gradient,
    };
    let turn = f64::from(angle).to_radians();
    let along = DVec2::new(turn.sin(), -turn.cos());
    let (min, max) = (rect.min().as_dvec2(), rect.max().as_dvec2());
    let corners = [min, max, DVec2::new(min.x, max.y), DVec2::new(max.x, min.y)];
    let corners = corners.map(|corner| corner.dot(along));
    let first = corners.into_iter().fold(f64::INFINITY, f64::min);
    let last = corners.into_iter().fold(f64::NEG_INFINITY, f64::max);
    let t = (at.dot(along) - first) / (last - first);
    mix(paint(from), paint(to), t.clamp(0.0, 1.0))
}

/// How much of a Gaussian lies past `x` standard deviations, by Simpson's rule.
fn past(x: f64) -> f64 {
    const STEPS: u32 = 64;
    let step = x.abs().min(8.0) / f64::from(STEPS);
    let sum: f64 = (0..=STEPS)
        .map(|n| {
            let weight = match n {
                0 | STEPS => 1.0,
                _ if n % 2 == 1 => 4.0,
                _ => 2.0,
            };
            let t = step * f64::from(n);
            weight * (-t * t / 2.0).exp()
        })
        .sum();
    let within = sum * step / 3.0 / (2.0 * std::f64::consts::PI).sqrt();
    0.5 - within.copysign(x)
}

/// What a pixel `at`, `px` of the node's units wide, is inside `node` and outside it, and how much
/// of it `node` covers.
fn model(node: &RectNode, at: DVec2, px: f64) -> (Paint, Paint, f64) {
    let back = paint(BACK);
    let own = distance(node.rect, node.radius, node.corners, at);
    let mut fill = colour(node.fill, node.rect, at);
    if let Some(Stroke { width, color }) = node.stroke
        && width > 0.0
        && color.a > 0.0
    {
        let band = (0.5 + (own + f64::from(width)) / px).clamp(0.0, 1.0);
        fill = mix(fill, paint(color), band);
    }
    let shadow = node.shadow.map_or([0.0; 4], |shadow| {
        let rect = node.rect.translate(shadow.offset).inflate(shadow.spread);
        let far = distance(rect, node.radius + shadow.spread, node.corners, at);
        let sigma = f64::from(shadow.blur) / 2.0;
        let there = if sigma > 0.0 {
            past(far / sigma)
        } else {
            (0.5 - far / px).clamp(0.0, 1.0)
        };
        paint(shadow.color).map(|channel| channel * there)
    });
    let coverage = (0.5 - own / px).clamp(0.0, 1.0);
    (over(fill, back), over(shadow, back), coverage)
}

/// `node`, drawn `scale` times as large over [`BACK`].
pub fn drawn(gpu: &Headless, node: RectNode, scale: f32) -> Vec<u8> {
    let mut scene = Scene::new(SIZE.0, SIZE.1);
    scene.set_wallpaper(Wallpaper::Solid(BACK));
    let group = GroupNode {
        transform: Mat4::from_scale(Vec3::new(scale, scale, 1.0)),
        ..GroupNode::default()
    };
    let group = scene.insert(scene.root(), group).unwrap();
    scene.insert(group, node).unwrap();
    render(gpu, &scene, &[])
}

/// Assert that each pixel of `node` is what is inside it and what is outside it, by how much of the
/// pixel it covers. Its shadow is only outside. Answers the coverage of each pixel and the picture.
pub fn assert_drawn(gpu: &Headless, name: &str, node: RectNode, scale: f32) -> (Vec<f64>, Vec<u8>) {
    let got = drawn(gpu, node, scale);
    let mut worst = (0.0f64, 0, 0);
    let (mut covered, mut edges) = (Vec::new(), 0);
    for (i, pixel) in got.as_chunks::<4>().0.iter().enumerate() {
        let (x, y) = (i as u32 % SIZE.0, i as u32 / SIZE.0);
        let scale = f64::from(scale);
        let at = (DVec2::new(f64::from(x), f64::from(y)) + 0.5) / scale;
        let (inside, outside, coverage) = model(&node, at, 1.0 / scale);
        for (want, got) in mix(outside, inside, coverage).into_iter().zip(pixel) {
            let off = (want * 255.0 - f64::from(*got)).abs();
            if off > worst.0 {
                worst = (off, x, y);
            }
        }
        edges += usize::from(coverage > 0.0 && coverage < 1.0);
        covered.push(coverage);
    }
    let (off, x, y) = worst;
    eprintln!("{name}: at most {off:.2} off, at {x}, {y}; {edges} pixels of edge");
    assert!(covered.contains(&1.0) && covered.contains(&0.0), "{name}");
    assert!(off <= MOST, "{name}: {off:.2} off at {x}, {y}");
    (covered, got)
}

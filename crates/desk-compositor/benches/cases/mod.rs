//! The compose bench's larger desks and what cloning a scene takes (#901): numbers to read a change
//! by, which nothing judges.
//!
//! The large desk is 50 windows of 1280x800 at 3840x2160, over each other, with 400 chrome nodes:
//! each window's frame (with its shadow), divider and title, four buttons in its title bar, and 25
//! bars with a label. It is drawn three ways:
//! * **large**: every window moves and every texture is repainted, each frame;
//! * **rest**: the windows lie flat and still, and a caret's part of one texture is repainted;
//! * **covered**: as at rest, under one opaque window that fills the target and repaints. The bars
//!   are in front of it.

use crate::shared::{self, Desk};
use desk_compositor::glam::{Mat4, Vec2, Vec3};
use desk_compositor::headless::{Headless, Target, upload_rgba};
use desk_compositor::*;
use serde_json::{Map, Value, json};
use std::hint::black_box;
use std::time::{Duration, Instant};

const SIZE: (u32, u32) = (3840, 2160);
const SURFACES: usize = 50;
const CONTENT: Vec2 = Vec2::new(1280.0, 800.0);
const BUTTONS: usize = 4;
const BARS: usize = 25;
/// A window's frame, divider and title, and its buttons; a bar and its label.
const CHROME: usize = SURFACES * (3 + BUTTONS) + BARS * 2;
/// How far a window's home is from the target's edges, more than it moves, so it stays on the
/// target and all of it is drawn.
const MARGIN: f32 = 64.0;
/// A caret's size, in the texture's pixels.
const CARET: (u32, u32) = (2, 20);

/// What was measured, by its section of `compose.measured.json`.
pub type Measured = Vec<(&'static str, Value)>;

/// Draw each case's `frames` after `warmup` of them, then clone `today`'s scene and the large one.
pub fn run(gpu: &Headless, today: &Scene, warmup: usize, frames: usize) -> Measured {
    let mut compositor = Compositor::new(&gpu.device, &gpu.queue, shared::FORMAT);
    let target = Target::new(&gpu.device, SIZE, shared::FORMAT);
    let mut desk = large(&mut compositor);
    let mut bench = Bench {
        compositor: &mut compositor,
        target: &target,
        warmup,
        frames,
    };
    let mut measured = Vec::new();

    let all = SURFACES + CHROME;
    let moves = |desk: &mut Desk, compositor: &mut Compositor, n: usize| {
        shared::animate(desk, compositor, n as f32 / 60.0);
    };
    measured.push(("composeLarge", bench.case("large", &mut desk, all, moves)));
    let clones = clones(today, &desk.scene, warmup, frames);

    settle(&mut desk);
    let queue = gpu.queue.clone();
    let blinks = |desk: &mut Desk, compositor: &mut Compositor, n: usize| {
        caret(&queue, &desk.textures[0], n);
        compositor.update_texture(desk.windows[0].texture, &desk.textures[0]);
    };
    measured.push(("composeRest", bench.case("rest", &mut desk, all, blinks)));

    let over = cover(gpu, &mut desk, bench.compositor);
    let repaints = |_: &mut Desk, compositor: &mut Compositor, _: usize| {
        compositor.update_texture(TextureId(u64::MAX), &over);
    };
    let covered = bench.case("covered", &mut desk, all + 1, repaints);
    measured.push(("composeCovered", covered));
    measured.push(("sceneClone", clones));
    measured
}

/// The large desk: its windows with their buttons, then the bars, in front, in a group of their own.
fn large(compositor: &mut Compositor) -> Desk {
    let theme = ChromeTheme::from_tokens(&shared::look(""));
    let title = theme.window.title_height;
    let (fill, radius) = (theme.window.divider, theme.window.radius / 2.0);
    let mut desk = shared::build_sized(SIZE, SURFACES, CONTENT, compositor, theme);
    let size = Vec2::new(SIZE.0 as f32, SIZE.1 as f32);
    let least = Vec2::new(CONTENT.x, CONTENT.y + title) / 2.0 + MARGIN;
    for window in &mut desk.windows {
        window.home = least + window.home / size * (size - least * 2.0);
    }
    let corner = Vec2::new(CONTENT.x, -(CONTENT.y + title)) / 2.0;
    let side = (title / 2.0).floor();
    for window in &desk.windows {
        for n in 0..BUTTONS {
            let x = corner.x - (n + 1) as f32 * (side + 6.0);
            let at = Rect::new(x, corner.y + side / 2.0, side, side);
            let button = RectNode {
                radius,
                ..RectNode::new(at, fill)
            };
            desk.scene.insert(window.group, button).unwrap();
        }
    }
    let bars = desk.scene.insert(desk.scene.root(), GroupNode::default());
    let bars = bars.unwrap();
    for n in 0..BARS {
        let wide = SIZE.0 as f32 / BARS as f32;
        let at = Rect::new(n as f32 * wide + 4.0, 8.0, wide - 8.0, 32.0);
        let label = Some("Desktop");
        desk.chrome.bar(&mut desk.scene, bars, at, label).unwrap();
    }
    desk
}

/// Lay every window flat where it is at home, on whole pixels.
fn settle(desk: &mut Desk) {
    for window in &desk.windows {
        let at = window.home.round();
        let group = GroupNode {
            transform: Mat4::from_translation(Vec3::new(at.x, at.y, 0.0)),
            ..GroupNode::default()
        };
        desk.scene.set(window.group, group).unwrap();
    }
}

/// The caret of `texture`, shown or not by turns.
fn caret(queue: &wgpu::Queue, texture: &wgpu::Texture, n: usize) {
    let shade = if n.is_multiple_of(2) { 255 } else { 0 };
    let pixels = [shade, shade, shade, 255].repeat((CARET.0 * CARET.1) as usize);
    let mut into = texture.as_image_copy();
    into.origin = wgpu::Origin3d { x: 64, y: 64, z: 0 };
    let layout = wgpu::TexelCopyBufferLayout {
        offset: 0,
        bytes_per_row: Some(CARET.0 * 4),
        rows_per_image: Some(CARET.1),
    };
    let size = wgpu::Extent3d {
        width: CARET.0,
        height: CARET.1,
        depth_or_array_layers: 1,
    };
    queue.write_texture(into, &pixels, layout, size);
}

/// Cover the windows, and not the bars, with one opaque surface of the target's size: its texture.
fn cover(gpu: &Headless, desk: &mut Desk, compositor: &mut Compositor) -> wgpu::Texture {
    let opaque = [40, 44, 52, 255].repeat((SIZE.0 * SIZE.1) as usize);
    let texture = upload_rgba(&gpu.device, &gpu.queue, SIZE, &opaque);
    let id = TextureId(u64::MAX);
    compositor.register_texture(id, &texture);
    let root = desk.scene.root();
    let scene = &mut desk.scene;
    let whole = Rect::new(0.0, 0.0, SIZE.0 as f32, SIZE.1 as f32);
    let surface = scene.insert(root, SurfaceNode::new(whole, id)).unwrap();
    let last = scene.children(root).len() - 1;
    scene.reorder(surface, last - 1).unwrap();
    texture
}

struct Bench<'a> {
    compositor: &'a mut Compositor,
    target: &'a Target,
    warmup: usize,
    frames: usize,
}

impl Bench<'_> {
    /// Measure frames of `desk`, each after `change` made it one, that draw `nodes` nodes.
    fn case(
        &mut self,
        name: &str,
        desk: &mut Desk,
        nodes: usize,
        change: impl Fn(&mut Desk, &mut Compositor, usize),
    ) -> Value {
        let (mut compose, mut frame, mut took) = (Vec::new(), Vec::new(), Vec::new());
        let mut calls = 0;
        for n in 0..self.warmup + self.frames {
            let start = Instant::now();
            change(desk, self.compositor, n);
            let stats = self.draw(desk, nodes);
            if n >= self.warmup {
                frame.push(start.elapsed());
                compose.push(stats.compose_time);
            }
            calls = stats.draw_calls;
        }
        // The GPU's own time, of frames of their own. Two more bring the last ones' times.
        for n in 0..self.frames + 2 {
            if n < self.frames {
                self.compositor.time_frame(n as u64);
            }
            change(desk, self.compositor, n);
            self.draw(desk, nodes);
            took.extend(self.compositor.gpu_times().iter().map(|time| time.took));
        }
        println!(
            "compose/{name} ({SURFACES} surfaces, {CHROME} chrome nodes)/{}x{}: {} frames",
            SIZE.0, SIZE.1, self.frames
        );
        println!("  nodes {nodes}, draw calls {calls}");
        let mut section = Map::new();
        times(&mut section, "compose CPU", "composeCpu", &compose);
        times(&mut section, "frame", "", &frame);
        times(&mut section, "GPU", "gpu", &took);
        section.extend([
            ("nodes".to_owned(), json!(nodes)),
            ("drawCalls".to_owned(), json!(calls)),
            ("surfaces".to_owned(), json!(SURFACES)),
            ("chrome".to_owned(), json!(CHROME)),
            ("width".to_owned(), json!(SIZE.0)),
            ("height".to_owned(), json!(SIZE.1)),
            ("frames".to_owned(), json!(self.frames)),
        ]);
        Value::Object(section)
    }

    /// Draw a frame and wait for the GPU to be done with it.
    fn draw(&mut self, desk: &Desk, nodes: usize) -> FrameStats {
        let (view, size) = (&self.target.view, self.target.size);
        let stats = self.compositor.render(&desk.scene, view, size);
        shared::wait(self.compositor.device());
        let missing = (stats.missing_textures, stats.missing_glyphs);
        assert!(stats.drawn && missing == (0, 0), "{stats:?}");
        assert_eq!(stats.nodes_drawn, nodes, "{stats:?}");
        stats
    }
}

/// What a clone of each scene takes, as the main thread makes one for the render thread. Letting go
/// of it, which the render thread does, is not timed.
fn clones(today: &Scene, large: &Scene, warmup: usize, count: usize) -> Value {
    let mut section = Map::new();
    for (name, scene) in [("today", today), ("large", large)] {
        let mut took = Vec::new();
        for n in 0..warmup + count {
            let start = Instant::now();
            let copy = black_box(scene.clone());
            let elapsed = start.elapsed();
            drop(copy);
            if n >= warmup {
                took.push(elapsed);
            }
        }
        println!("scene clone/{name} ({} nodes): {count} clones", scene.len());
        times(&mut section, "clone", name, &took);
        section.insert(format!("{name}Nodes"), json!(scene.len()));
    }
    section.insert("clones".to_owned(), json!(count));
    Value::Object(section)
}

/// Print `took` as `label` and keep its median and p95 as `key`'s; nothing where none was timed.
fn times(section: &mut Map<String, Value>, label: &str, key: &str, took: &[Duration]) {
    if took.is_empty() {
        println!("  {label} ms: not timed on this adapter");
        return;
    }
    let [min, median, p95, max] = shared::summary(took);
    println!("  {label} ms: min {min:.4} median {median:.4} p95 {p95:.4} max {max:.4}");
    for (name, value) in [("medianMs", median), ("p95Ms", p95)] {
        let name = match key {
            "" => name.to_owned(),
            key => format!("{key}{}{}", name[..1].to_uppercase(), &name[1..]),
        };
        section.insert(name, json!((value * 1e4).round() / 1e4));
    }
}

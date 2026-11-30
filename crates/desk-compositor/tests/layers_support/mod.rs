//! What `tests/layers.rs` draws, and `tests/backdrop.rs` too, and the one rule it holds a fading
//! group to.
#![allow(dead_code)]

use desk_compositor::glam::{Mat4, Vec2, Vec3};
use desk_compositor::headless::{Headless, Target, upload_rgba};
use desk_compositor::*;

use crate::support::{FORMAT, SIZE, checker, compositor};

pub const PAGE: TextureId = TextureId(1);
const PAGE_SIZE: (u32, u32) = (90, 60);

pub fn back() -> Color {
    Color::rgba8(30, 60, 110, 255)
}

pub fn red() -> Color {
    Color::rgba8(220, 40, 30, 255)
}

pub fn green() -> Color {
    Color::rgba8(40, 200, 90, 255)
}

pub fn moved(x: f32, y: f32) -> Mat4 {
    Mat4::from_translation(Vec3::new(x, y, 0.0))
}

pub fn faded(opacity: f32) -> GroupNode {
    GroupNode {
        opacity,
        ..GroupNode::default()
    }
}

pub fn shadow() -> Shadow {
    Shadow {
        offset: Vec2::new(4.0, 7.0),
        blur: 14.0,
        spread: 2.0,
        color: Color::BLACK.fade(0.7),
    }
}

/// A frame of `scene` and what it took, by `compositor`, which has the page's texture.
pub fn draw(gpu: &Headless, compositor: &mut Compositor, scene: &Scene) -> (FrameStats, Vec<u8>) {
    let target = Target::new(&gpu.device, scene.viewport(), FORMAT);
    let stats = compositor.render(scene, &target.view, target.size);
    assert!(stats.drawn && stats.missing_textures == 0, "{stats:?}");
    let rgba = target.read_rgba(&gpu.device, &gpu.queue).expect("readback");
    (stats, rgba)
}

pub fn with_page(gpu: &Headless) -> Compositor {
    let mut compositor = compositor(gpu);
    let page = checker(PAGE_SIZE, 1, [250, 250, 250, 255], [20, 20, 30, 255]);
    let page = upload_rgba(&gpu.device, &gpu.queue, PAGE_SIZE, &page);
    compositor.register_texture(PAGE, &page);
    compositor
}

/// Shapes that overlap, about the origin: a shadow under a frame, a line across it, and a page that
/// is texel for texel where its group is flat.
pub fn shapes(scene: &mut Scene, group: NodeId) {
    let frame = RectNode {
        radius: 9.0,
        shadow: Some(shadow()),
        stroke: Some(Stroke {
            width: 1.5,
            color: Color::WHITE,
        }),
        ..RectNode::new(Rect::new(-50.0, -40.0, 100.0, 80.0), red())
    };
    scene.insert(group, frame).unwrap();
    let line = RectNode::new(Rect::new(-60.0, -30.0, 120.0, 6.5), green());
    scene.insert(group, line).unwrap();
    let (w, h) = (PAGE_SIZE.0 as f32, PAGE_SIZE.1 as f32);
    let page = SurfaceNode::new(Rect::new(-40.0, -20.0, w, h), PAGE);
    scene.insert(group, page).unwrap();
}

/// The same with a title over them.
pub fn things(scene: &mut Scene, group: NodeId) {
    shapes(scene, group);
    let style = TextStyle {
        font: FontStack::new(r#""Inter", sans-serif"#),
        size: 15.0,
        weight: 600,
        color: Color::rgba8(255, 220, 60, 255),
        ..TextStyle::default()
    };
    let title = TextNode::new(Rect::new(-44.0, -34.0, 90.0, 22.0), "Calendar", style);
    scene.insert(group, title).unwrap();
}

/// How a case puts `group`, the one that fades, into a scene, and what is in and over it.
pub type Case<'a> = &'a dyn Fn(&mut Scene, GroupNode);

/// Assert that the case drawn at `opacity` is the mix of what it draws at 0 and at 1, and that it
/// is drawn as `layers` layers.
pub fn assert_mixed(gpu: &Headless, name: &str, opacity: f32, layers: usize, case: Case<'_>) {
    // Each frame by a compositor of its own, whose targets have nothing in them.
    let at = |opacity: f32| {
        let mut scene = Scene::new(SIZE.0, SIZE.1);
        scene.set_wallpaper(Wallpaper::Gradient(Gradient {
            from: back(),
            to: Color::rgba8(150, 120, 60, 255),
            angle: 180.0,
        }));
        case(&mut scene, faded(opacity));
        draw(gpu, &mut with_page(gpu), &scene)
    };
    let ((_, without), (_, with), (stats, got)) = (at(0.0), at(1.0), at(opacity));
    assert_eq!(stats.layers, layers, "{name}: {stats:?}");
    assert!(without != with, "{name}: nothing of it shows");
    let mut worst = (0.0f32, 0);
    for (i, ((a, b), got)) in without.iter().zip(&with).zip(&got).enumerate() {
        let want = f32::from(*a) + (f32::from(*b) - f32::from(*a)) * opacity;
        let off = (f32::from(*got) - want).abs();
        if off > worst.0 {
            worst = (off, i / 4);
        }
    }
    let (off, at) = (worst.0, (worst.1 as u32 % SIZE.0, worst.1 as u32 / SIZE.0));
    eprintln!("{name}: at most {off:.2} off, at {at:?}");
    // What is rounded to 8 bits: each thing blended into the layer, the layer, and the frames.
    assert!(off <= 3.0, "{name}: {off:.2} off at {at:?}");
}

//! Items of every kind over each other (#902): however they are drawn, what they look like stays.

mod support;

use desk_compositor::glam::{Mat4, Vec2, Vec3};
use desk_compositor::headless::upload_rgba;
use desk_compositor::*;
use support::{SIZE, assert_snapshot, checker, gpu, gradient, render};

const A: TextureId = TextureId(1);
const B: TextureId = TextureId(2);

fn scene() -> Scene {
    let mut scene = Scene::new(SIZE.0, SIZE.1);
    scene.set_wallpaper(Wallpaper::Solid(Color::hex(0x141416)));
    scene
}

fn label(x: f32, y: f32, text: &str) -> TextNode {
    let style = TextStyle {
        font: FontStack::new(r#""Inter", sans-serif"#),
        size: 14.0,
        weight: 500,
        color: Color::WHITE,
        ..TextStyle::default()
    };
    TextNode::new(Rect::new(x, y, 80.0, 20.0), text, style)
}

/// Shapes, surfaces of both kinds and text, over each other, see-through and turned about, so that
/// an item drawn out of order, or with another's numbers, shows. Each group fades as one picture:
/// the snapshot is the mix of the 64 frames with each of the six groups at 0 or at 1 (ADR 0424).
#[test]
fn overlapping_translucent_items_keep_their_order() {
    let Some(gpu) = gpu("overlapping_translucent_items_keep_their_order") else {
        return;
    };
    let clear = |rgba: Vec<u8>, alpha: u8| -> Vec<u8> {
        // Premultiplied, as a surface's pixels are.
        let scale = |c: u8| (u16::from(c) * u16::from(alpha) / 255) as u8;
        rgba.as_chunks::<4>()
            .0
            .iter()
            .flat_map(|p| [scale(p[0]), scale(p[1]), scale(p[2]), alpha])
            .collect()
    };
    let first = clear(
        checker((64, 64), 8, [230, 80, 60, 255], [250, 210, 90, 255]),
        170,
    );
    let second = clear(gradient((64, 64)), 130);
    let first = upload_rgba(&gpu.device, &gpu.queue, (64, 64), &first);
    let second = upload_rgba(&gpu.device, &gpu.queue, (64, 64), &second);

    let mut scene = scene();
    scene.set_wallpaper(Wallpaper::Gradient(Gradient {
        from: Color::hex(0x1d2333),
        to: Color::hex(0x3b2a4d),
        angle: 180.0,
    }));
    let root = scene.root();
    let colours = [0xde4f4f, 0x4fde7a, 0x4f7ade, 0xdec84f, 0xc24fde, 0x4fd6de];
    for (i, colour) in colours.into_iter().enumerate() {
        let n = i as f32;
        let turned = GroupNode {
            transform: Mat4::from_translation(Vec3::new(30.0 + n * 32.0, 50.0 + n * 8.0, 0.0))
                * Mat4::from_rotation_z((n - 2.5) * 0.15),
            opacity: 0.85,
            clip: (i == 3).then(|| Rect::new(-40.0, -30.0, 70.0, 60.0)),
        };
        let turned = scene.insert(root, turned).unwrap();
        let shape = RectNode {
            radius: 4.0 + n,
            stroke: Some(Stroke {
                width: 2.0,
                color: Color::WHITE.fade(0.7),
            }),
            shadow: Some(Shadow {
                offset: Vec2::new(3.0, 5.0),
                blur: 8.0,
                spread: 1.0,
                color: Color::BLACK.fade(0.5),
            }),
            ..RectNode::new(
                Rect::new(-28.0, -22.0, 56.0, 44.0),
                Color::hex(colour).fade(0.6),
            )
        };
        scene.insert(turned, shape).unwrap();
        let line = Rect::new(-24.0, 2.0 + n, 48.0, 6.0);
        let line = RectNode::new(line, Color::WHITE.fade(0.4));
        scene.insert(turned, line).unwrap();
        let id = if i % 2 == 0 { A } else { B };
        let surface = SurfaceNode {
            radius: 6.0,
            opacity: 0.8,
            grey: n * 0.15,
            ..SurfaceNode::new(Rect::new(-14.0, -30.0, 40.0, 40.0), id)
        };
        scene.insert(turned, surface).unwrap();
        scene.insert(turned, label(-26.0, -8.0, "Notes")).unwrap();
    }
    // On whole pixels, over the rest and under one more shape and its label.
    let exact = SurfaceNode {
        whole_pixels: true,
        opacity: 0.7,
        ..SurfaceNode::new(Rect::new(96.0, 88.0, 64.0, 64.0), A)
    };
    scene.insert(root, exact).unwrap();
    let over = RectNode {
        radius: 8.0,
        ..RectNode::new(
            Rect::new(120.0, 110.0, 110.0, 30.0),
            Color::hex(0x101014).fade(0.6),
        )
    };
    scene.insert(root, over).unwrap();
    scene.insert(root, label(128.0, 116.0, "Files")).unwrap();

    let rgba = render(&gpu, &scene, &[(A, &first), (B, &second)]);
    assert_snapshot(&gpu, "overlapping", SIZE, &rgba);
}

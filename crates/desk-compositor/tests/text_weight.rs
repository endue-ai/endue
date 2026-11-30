//! Text of one style is about as heavy in white on black as in black on white (#910, ADR 0427). How
//! heavy is how much light its pixels take from what is behind them, or add to it.

mod support;

use desk_compositor::glam::{Mat4, Vec3};
use desk_compositor::headless::Headless;
use desk_compositor::*;
use support::{gpu, pixel, render};

const SIZE: (u32, u32) = (640, 80);
/// The size, the weight and the scale: those of the desk's text.
const CASES: [(f32, u16, f32); 8] = [
    (12.0, 400, 1.0),
    (12.0, 400, 2.0),
    (12.0, 500, 1.0),
    (12.0, 500, 2.0),
    (14.0, 400, 1.0),
    (14.0, 400, 2.0),
    (14.0, 500, 1.0),
    (14.0, 500, 2.0),
];
/// The most the two may differ by, of their mean: 0.70 before the curve and 0.001 with it.
const MOST: f64 = 0.35;

fn drawn(
    gpu: &Headless,
    (size, weight, scale): (f32, u16, f32),
    text: Color,
    ground: Color,
) -> Vec<u8> {
    let mut scene = Scene::new(SIZE.0, SIZE.1);
    scene.set_wallpaper(Wallpaper::Solid(ground));
    let zoom = GroupNode {
        transform: Mat4::from_scale(Vec3::new(scale, scale, 1.0)),
        ..GroupNode::default()
    };
    let root = scene.insert(scene.root(), zoom).unwrap();
    let style = TextStyle {
        font: FontStack::new(r#""Inter", "Noto Sans KR", sans-serif"#),
        size,
        weight,
        color: text,
        ..TextStyle::default()
    };
    let line = Rect::new(8.0, 4.0, 300.0, 32.0);
    let text = TextNode::new(line, "Settings — Files 설정 · 한글 제목", style);
    let fits = support::test_fonts().measure(&text).0 < line.width;
    assert!(fits, "it is cut short");
    scene.insert(root, text).unwrap();
    render(gpu, &scene, &[])
}

/// The light of an encoded value (IEC 61966-2-1).
fn light(value: u8) -> f64 {
    let v = f64::from(value) / 255.0;
    match v {
        _ if v <= 0.04045 => v / 12.92,
        _ => ((v + 0.055) / 1.055).powf(2.4),
    }
}

#[test]
fn stems_are_about_as_dark_on_white_as_on_black() {
    let Some(gpu) = gpu("stems_are_about_as_dark_on_white_as_on_black") else {
        return;
    };
    let mut worst = 0f64;
    for case in CASES {
        let white = drawn(&gpu, case, Color::WHITE, Color::BLACK);
        let black = drawn(&gpu, case, Color::BLACK, Color::WHITE);
        let all = (0..SIZE.1).flat_map(|y| (0..SIZE.0).map(move |x| (x, y)));
        // Those a glyph touches: any of its light on black shows it.
        let of = |rgba: &[u8], (x, y)| light(pixel(rgba, SIZE.0, x, y)[0]);
        let ink: Vec<(f64, f64)> = all
            .filter(|&at| of(&white, at) > 0.0)
            .map(|at| (of(&white, at), 1.0 - of(&black, at)))
            .collect();
        let count = ink.len() as f64;
        let on_black = ink.iter().map(|ink| ink.0).sum::<f64>() / count;
        let on_white = ink.iter().map(|ink| ink.1).sum::<f64>() / count;
        let apart = (on_black - on_white) / ((on_black + on_white) / 2.0);
        println!("{case:?}: {on_black:.5} on black, {on_white:.5} on white, {apart:+.5} apart");
        worst = worst.max(apart.abs());
    }
    assert!(worst <= MOST, "{worst:.4} apart");
}

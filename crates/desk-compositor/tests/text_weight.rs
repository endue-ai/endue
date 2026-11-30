//! Text of one style is about as heavy in white on black as in black on white (#910, ADR 0428). How
//! heavy is how much light its pixels take from what is behind them, or add to it.

mod support;

use desk_compositor::glam::{Mat4, Vec3};
use desk_compositor::headless::{Headless, Target};
use desk_compositor::*;
use support::{FORMAT, compositor, gpu, pixel, render};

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
/// How strong the curve is, as in the shader.
const CURVE: f64 = 0.95;
const TITLE: &str = "Settings — Files 설정 · 한글 제목";
/// No two of its glyphs share a pixel. Where two do, each of them has the curve.
const APART: &str = "S e t t i n g s — F i l e s 설 정 · 한 글 제 목";

fn drawn(
    gpu: &Headless,
    (size, weight, scale): (f32, u16, f32),
    text: &str,
    color: Color,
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
        color,
        ..TextStyle::default()
    };
    let line = Rect::new(8.0, 4.0, 312.0, 32.0);
    let text = TextNode::new(line, text, style);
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
        let white = drawn(&gpu, case, TITLE, Color::WHITE, Color::BLACK);
        let black = drawn(&gpu, case, TITLE, Color::BLACK, Color::WHITE);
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

#[test]
fn the_curve_goes_by_how_light_the_texts_colour_is() {
    let Some(gpu) = gpu("the_curve_goes_by_how_light_the_texts_colour_is") else {
        return;
    };
    let luma = |[r, g, b]: [u8; 3]| {
        (0.2126 * f64::from(r) + 0.7152 * f64::from(g) + 0.0722 * f64::from(b)) / 255.0
    };
    let rgb = |[r, g, b]: [u8; 3]| Color::rgba8(r, g, b, 255);
    // The curve leaves this one as it is, so its red on black is how much a pixel is covered.
    let middle = [255, 102, 0];
    assert!((luma(middle) - 0.5).abs() < 0.002);
    for case in [(14.0, 400, 1.0), (12.0, 500, 2.0)] {
        let covered = drawn(&gpu, case, APART, rgb(middle), Color::BLACK);
        let (mut worst, mut edges) = (0f64, 0);
        for (colour, ground) in [
            ([255, 255, 255], 0),
            ([0, 0, 0], 255),
            ([64, 64, 64], 255),
            ([255, 0, 0], 0),
            ([0, 255, 0], 0),
            ([0, 0, 255], 255),
            ([210, 70, 230], 0),
        ] {
            let got = drawn(&gpu, case, APART, rgb(colour), rgb([ground; 3]));
            for at in (0..SIZE.1).flat_map(|y| (0..SIZE.0).map(move |x| (x, y))) {
                let c = f64::from(pixel(&covered, SIZE.0, at.0, at.1)[0]) / 255.0;
                let curved = c + CURVE * (2.0 * luma(colour) - 1.0) * c * (1.0 - c);
                let got = pixel(&got, SIZE.0, at.0, at.1);
                for (got, text) in got.into_iter().zip(colour) {
                    let ground = f64::from(ground);
                    let want = ground + (f64::from(text) - ground) * curved;
                    worst = worst.max((f64::from(got) - want).abs());
                }
                edges += usize::from(c > 0.0 && c < 1.0);
            }
        }
        println!("{case:?}: at most {worst:.2} off, {edges} pixels of edge");
        assert!(edges > 5000, "{edges}");
        assert!(worst <= 1.0, "{case:?}: {worst:.2} off");
    }
}

#[test]
fn emoji_are_as_they_are_whatever_the_texts_colour_is() {
    let Some(gpu) = gpu("emoji_are_as_they_are") else {
        return;
    };
    let mut seen = Vec::new();
    for color in [Color::WHITE, Color::BLACK] {
        let mut compositor = compositor(&gpu);
        compositor.set_fonts(Fonts::system());
        let mut scene = Scene::new(SIZE.0, SIZE.1);
        scene.set_wallpaper(Wallpaper::Solid(Color::hex(0x808080)));
        let style = TextStyle {
            size: 40.0,
            color,
            ..TextStyle::default()
        };
        let line = Rect::new(8.0, 8.0, 600.0, 64.0);
        let emoji = TextNode::new(line, "😀🎉🍎", style);
        scene.insert(scene.root(), emoji).unwrap();
        let target = Target::new(&gpu.device, SIZE, FORMAT);
        let stats = compositor.render(&scene, &target.view, SIZE);
        if stats.missing_glyphs > 0 {
            eprintln!("emoji_are_as_they_are: this machine lacks emoji");
            return;
        }
        seen.push(target.read_rgba(&gpu.device, &gpu.queue).unwrap());
    }
    let off = seen[0].iter().zip(&seen[1]).map(|(a, b)| a.abs_diff(*b));
    assert!(off.max() <= Some(2));
    let coloured = |p: &[u8]| p[0].abs_diff(p[2]) > 80;
    assert!(seen[0].chunks(4).any(coloured), "they are drawn in colour");
}

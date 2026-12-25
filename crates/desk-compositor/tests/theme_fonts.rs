//! The fonts a theme brings (#910, ADR 0428): titles are set in them, what they lack falls back,
//! and they go with the theme, down to the last pixel.

mod support;

use desk_compositor::glam::{Mat4, Vec3};
use desk_compositor::headless::{Headless, Target};
use desk_compositor::*;
use std::path::PathBuf;
use std::slice::from_ref;
use support::{FORMAT, SIZE, assert_snapshot, compositor, gpu, test_fonts};

const AMBER: &str = r#""IBM Plex Mono", monospace"#;
const PAPER: &str = r#""Literata", serif"#;

fn file(path: &str) -> Vec<u8> {
    let apps = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../apps");
    std::fs::read(apps.join(path)).expect("a theme's font")
}

/// Amber's font, which its file calls "IBM Plex Mono Var".
fn amber() -> ThemeFont {
    let woff2 = file("theme-amber/fonts/ibm-plex-mono.woff2");
    ThemeFont::read("IBM Plex Mono", (100, 700), false, &woff2).unwrap()
}

fn paper() -> ThemeFont {
    let woff2 = file("theme-paper/fonts/literata.woff2");
    ThemeFont::read("Literata", (200, 900), false, &woff2).unwrap()
}

fn line(y: f32, text: &str, font: &str, weight: u16) -> TextNode {
    let style = TextStyle {
        font: FontStack::new(font),
        size: 18.0,
        weight,
        ..TextStyle::default()
    };
    TextNode::new(Rect::new(12.0, y, 232.0, 32.0), text, style)
}

fn scene(lines: &[TextNode]) -> Scene {
    let mut scene = Scene::new(SIZE.0, SIZE.1);
    scene.set_wallpaper(Wallpaper::Solid(Color::hex(0x141416)));
    for line in lines {
        scene.insert(scene.root(), line.clone()).unwrap();
    }
    scene
}

fn frame(gpu: &Headless, compositor: &mut Compositor, scene: &Scene) -> (FrameStats, Vec<u8>) {
    let target = Target::new(&gpu.device, SIZE, FORMAT);
    compositor.invalidate();
    let stats = compositor.render(scene, &target.view, SIZE);
    (stats, target.read_rgba(&gpu.device, &gpu.queue).unwrap())
}

#[test]
fn a_title_is_set_in_the_font_a_theme_brings() {
    let mut fonts = test_fonts();
    let stack = FontStack::new(AMBER);
    assert_eq!(fonts.family_of(&stack), "Inter", "no machine has it");
    let mut themed = fonts.themed(&[amber(), paper()]);
    assert_eq!(themed.family_of(&stack), "IBM Plex Mono");
    assert_eq!(themed.faces(), fonts.faces() + 2);
    // Every letter is as wide as another, in each weight.
    for weight in [100, 400, 700, 900] {
        let mut width = |text| themed.measure(&line(0.0, text, AMBER, weight)).0;
        let (thin, wide) = (width("iiiiiiii"), width("MMMMMMMM"));
        assert!((thin - wide).abs() < 0.01, "{weight}: {thin} and {wide}");
    }

    let Some(gpu) = gpu("a_title_is_set_in_the_font_a_theme_brings") else {
        return;
    };
    let lines = [
        line(12.0, "Settings — Files", AMBER, 400),
        line(48.0, "Settings — Files", AMBER, 700),
        line(84.0, "Settings — Files", PAPER, 400),
        line(120.0, "Settings — Files", PAPER, 900),
    ];
    let mut compositor = compositor(&gpu);
    compositor.set_fonts(themed);
    let (stats, rgba) = frame(&gpu, &mut compositor, &scene(&lines));
    assert_eq!(stats.missing_glyphs, 0);
    assert_snapshot(&gpu, "theme_fonts", SIZE, &rgba);
}

#[test]
fn a_character_the_themes_font_lacks_falls_back() {
    let Some(gpu) = gpu("a_character_the_themes_font_lacks_falls_back") else {
        return;
    };
    let scene = scene(&[line(40.0, "Files 설정 设置", AMBER, 500)]);
    let mut live = compositor(&gpu);
    let alone = Fonts::from_data([]).themed(&[amber()]);
    live.set_fonts(alone);
    let (without, _) = frame(&gpu, &mut live, &scene);
    assert_eq!(without.missing_glyphs, 4, "it has none of these");
    live.set_fonts(test_fonts().themed(&[amber()]));
    let (with, _) = frame(&gpu, &mut live, &scene);
    assert_eq!((with.glyphs, with.missing_glyphs), (without.glyphs, 0));
}

#[test]
fn a_switch_and_back_drops_the_first_font_and_the_atlas_does_not_grow() {
    let Some(gpu) = gpu("a_switch_and_back") else {
        return;
    };
    let base = test_fonts();
    let faces = base.faces();
    // Enough sizes that the atlas has to grow for them.
    let lines: Vec<TextNode> = (0..5)
        .map(|n| {
            let mut text = line(n as f32 * 31.0, "ABCDEFGH abcdefgh 0123", AMBER, 500);
            text.style.size = 18.0 + n as f32 * 3.0;
            text.style.font = FontStack::new(&format!("{AMBER}, {PAPER}"));
            text
        })
        .collect();
    let scene = scene(&lines);
    let themes = [vec![amber()], vec![paper()], vec![amber()], vec![]];
    let mut live = compositor(&gpu);
    live.set_fonts(base.themed(&[]));
    let (mut side, mut in_use) = (0, faces);
    for (n, fonts) in themes.iter().enumerate() {
        let themed = base.themed(fonts);
        assert_eq!(themed.faces(), faces + fonts.len());
        // From the one before too: its fonts are gone.
        let again = themed.themed(fonts);
        assert_eq!(again.faces(), faces + fonts.len());
        let before = live.set_fonts(themed).map(|before| before.faces());
        assert_eq!(before, Some(in_use), "{n}: those in use come back");
        in_use = faces + fonts.len();
        let (_, got) = frame(&gpu, &mut live, &scene);
        let mut new = compositor(&gpu);
        new.set_fonts(base.themed(fonts));
        let (_, want) = frame(&gpu, &mut new, &scene);
        assert_eq!(live.glyphs_resident(), new.glyphs_resident(), "{n}");
        assert!(got == want, "{n}: as a new compositor draws it");
        if n == 0 {
            side = live.atlas_side();
        }
        assert!(live.atlas_side() <= side.max(new.atlas_side()), "{n}");
        assert!(n != 2 || live.atlas_side() == side, "back again");
    }
}

#[test]
fn nothing_of_the_font_before_shows_at_the_edges_of_text() {
    let Some(gpu) = gpu("nothing_of_the_font_before") else {
        return;
    };
    let base = test_fonts();
    // Not at whole pixels, so a glyph's edges are mixed with what is around it in the atlas.
    let scaled = |font: &str, scale: f32, size: f32| {
        let mut scene = Scene::new(SIZE.0, SIZE.1);
        scene.set_wallpaper(Wallpaper::Solid(Color::hex(0x141416)));
        let shift = Mat4::from_translation(Vec3::new(0.37, 0.21, 0.0));
        let zoom = GroupNode {
            transform: shift * Mat4::from_scale(Vec3::new(scale, scale, 1.0)),
            ..GroupNode::default()
        };
        let root = scene.insert(scene.root(), zoom).unwrap();
        for n in 0..4u8 {
            let step = f32::from(n);
            let mut text = line(step * 38.0, "Agjpq|{}[] Hh0123 ÂÊ", font, 500);
            text.style.size = size + step * 3.0;
            scene.insert(root, text).unwrap();
        }
        scene
    };
    for (before, after, font) in [(paper(), amber(), AMBER), (amber(), paper(), PAPER)] {
        for scale in [0.71, 0.93, 1.07] {
            let mut live = compositor(&gpu);
            live.set_fonts(base.themed(from_ref(&before)));
            let other = if font == AMBER { PAPER } else { AMBER };
            frame(&gpu, &mut live, &scaled(other, 1.0, 13.0));
            live.set_fonts(base.themed(from_ref(&after)));
            let scene = scaled(font, scale, 12.0);
            let (_, got) = frame(&gpu, &mut live, &scene);
            let mut new = compositor(&gpu);
            new.set_fonts(base.themed(from_ref(&after)));
            let (_, want) = frame(&gpu, &mut new, &scene);
            assert_eq!(live.atlas_side(), new.atlas_side(), "its glyphs lie alike");
            let off = got.iter().zip(&want).map(|(a, b)| a.abs_diff(*b)).max();
            assert_eq!(off, Some(0), "{font} at {scale}");
        }
    }
}

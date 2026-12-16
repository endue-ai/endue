//! What `chrome/glow.rs` draws round a window Eris or an agent at work is at.

use super::*;
use crate::node::NodeKind;
use crate::theme::{ChromeTheme, Tokens};

fn lit(scene: &Scene, node: NodeId) -> RectNode {
    match &scene.node(node).unwrap().kind {
        NodeKind::Rect(rect) => *rect,
        other => panic!("the glow is a rectangle, not {other:?}"),
    }
}

#[test]
fn a_window_eris_is_at_glows_in_her_gold_just_outside_its_frame_and_under_it() {
    let mut scene = Scene::new(800, 600);
    let mut chrome = Chrome::new(ChromeTheme::default());
    let root = scene.root();
    let at = Rect::new(100.0, 80.0, 400.0, 300.0);
    let w = chrome
        .window(&mut scene, root, at, "Mail", None, false)
        .unwrap();
    let glow = chrome
        .glow(&mut scene, &w, 1.0, LitBy::Eris)
        .unwrap()
        .expect("lit");
    let brand = chrome.theme().window.glow;
    let node = lit(&scene, glow);
    // The rim lies 3 px outside the frame, 1.5 px wide, a gap before it, in the window's
    // own units.
    assert_eq!(node.rect, Rect::new(-3.0, -3.0, 406.0, 306.0));
    assert_eq!(node.radius, chrome.theme().window.radius + 3.0);
    assert_eq!(
        node.fill,
        Color::TRANSPARENT.into(),
        "nothing over the window"
    );
    let rim = node.stroke.unwrap();
    assert_eq!((rim.width, rim.color), (1.5, brand.fade(0.75)));
    let halo = node.shadow.unwrap();
    assert_eq!(
        (halo.offset, halo.spread, halo.blur),
        (Vec2::ZERO, 0.0, 16.0)
    );
    assert_eq!(halo.color, brand.fade(0.32));
    // Under the frame, so only what lies outside the window shows; the pointer goes through.
    assert_eq!(scene.children(w.group)[..2], [glow, w.frame]);
    assert!(!scene.node(glow).unwrap().hit);
}

#[test]
fn a_window_she_only_looks_at_glows_softer_and_a_dark_one_has_no_glow_at_all() {
    let mut scene = Scene::new(800, 600);
    let mut chrome = Chrome::new(ChromeTheme::default());
    let root = scene.root();
    let at = Rect::new(0.0, 0.0, 400.0, 300.0);
    let w = chrome
        .window(&mut scene, root, at, "Mail", None, true)
        .unwrap();
    let before = scene.children(w.group).len();
    assert_eq!(chrome.glow(&mut scene, &w, 0.0, LitBy::Eris).unwrap(), None);
    assert_eq!(
        chrome.glow(&mut scene, &w, -1.0, LitBy::Eris).unwrap(),
        None
    );
    assert_eq!(scene.children(w.group).len(), before, "nothing drawn");
    let soft = chrome
        .glow(&mut scene, &w, 0.6, LitBy::Eris)
        .unwrap()
        .expect("lit");
    let brand = chrome.theme().window.glow;
    let rim = lit(&scene, soft).stroke.unwrap().color;
    assert!((rim.a - brand.a * 0.45).abs() < 1e-6, "{rim:?}");
    let halo = lit(&scene, soft).shadow.unwrap().color;
    assert!((halo.a - brand.a * 0.192).abs() < 1e-6, "{halo:?}");
    // The window the person is using: a faint rim.
    let faint = chrome
        .glow(&mut scene, &w, 0.3, LitBy::Eris)
        .unwrap()
        .expect("lit");
    let rim = lit(&scene, faint).stroke.unwrap().color;
    assert!((rim.a - brand.a * 0.225).abs() < 1e-6, "{rim:?}");
    // Past full it is full.
    let full = chrome
        .glow(&mut scene, &w, 7.0, LitBy::Eris)
        .unwrap()
        .expect("lit");
    assert_eq!(lit(&scene, full).stroke.unwrap().color, brand.fade(0.75));
}

#[test]
fn a_window_an_agent_uses_glows_in_the_agents_blue_and_follows_a_new_look() {
    let mut scene = Scene::new(800, 600);
    let mut chrome = Chrome::new(ChromeTheme::default());
    let root = scene.root();
    let at = Rect::new(0.0, 0.0, 400.0, 300.0);
    let w = chrome
        .window(&mut scene, root, at, "Codex", None, false)
        .unwrap();
    let glow = chrome
        .glow(&mut scene, &w, 1.0, LitBy::Agent)
        .unwrap()
        .expect("lit");
    let node = lit(&scene, glow);
    let blue = Color::hex(0x5b9bf5);
    assert_eq!(
        node.stroke.unwrap().color,
        blue.fade(0.75),
        "the endue look's info blue"
    );
    assert_eq!(node.shadow.unwrap().color, blue.fade(0.32));
    assert_ne!(blue, chrome.theme().window.glow, "not her gold");
    let teal: Tokens = [("info", "#2bb3a6")].into_iter().collect();
    chrome.set_theme(&mut scene, ChromeTheme::from_tokens(&teal));
    assert_eq!(
        lit(&scene, glow).stroke.unwrap().color,
        Color::hex(0x2bb3a6).fade(0.75)
    );
}

#[test]
fn the_glow_takes_the_themes_gold_and_follows_a_new_look() {
    let mut scene = Scene::new(800, 600);
    let mut chrome = Chrome::new(ChromeTheme::default());
    let root = scene.root();
    let at = Rect::new(0.0, 0.0, 400.0, 300.0);
    let w = chrome
        .window(&mut scene, root, at, "Mail", None, false)
        .unwrap();
    let glow = chrome
        .glow(&mut scene, &w, 1.0, LitBy::Eris)
        .unwrap()
        .expect("lit");
    assert_eq!(
        lit(&scene, glow).stroke.unwrap().color,
        Color::hex(0xe8c98a).fade(0.75),
        "the endue look's gold"
    );
    let amber: Tokens = [("eris", "#f2b84b")].into_iter().collect();
    chrome.set_theme(&mut scene, ChromeTheme::from_tokens(&amber));
    let node = scene.node(glow).unwrap();
    assert!(!node.hit, "still lets the pointer through");
    assert_eq!(
        lit(&scene, glow).stroke.unwrap().color,
        Color::hex(0xf2b84b).fade(0.75)
    );
}

#[test]
fn a_point_round_the_rim_goes_clockwise_from_the_top_edge_and_wraps() {
    let r = Rect::new(10.0, 20.0, 100.0, 60.0);
    let near = |a: Vec2, b: Vec2| (a - b).length() < 1e-3;
    // No corners: the perimeter is 320, the top edge its first 100.
    assert!(near(rim_point(r, 0.0, 0.0), Vec2::new(10.0, 20.0)));
    assert!(near(rim_point(r, 0.0, 50.0 / 320.0), Vec2::new(60.0, 20.0)));
    assert!(near(
        rim_point(r, 0.0, 130.0 / 320.0),
        Vec2::new(110.0, 50.0)
    ));
    assert!(near(
        rim_point(r, 0.0, 210.0 / 320.0),
        Vec2::new(60.0, 80.0)
    ));
    assert!(near(
        rim_point(r, 0.0, 290.0 / 320.0),
        Vec2::new(10.0, 50.0)
    ));
    assert!(
        near(rim_point(r, 0.0, 1.0), rim_point(r, 0.0, 0.0)),
        "it wraps"
    );
    assert!(near(rim_point(r, 0.0, -0.25), rim_point(r, 0.0, 0.75)));
    // Rounded corners: it starts where the top edge leaves the corner and goes round it.
    let round = rim_point(r, 10.0, 0.0);
    assert!(near(round, Vec2::new(20.0, 20.0)), "{round:?}");
    let total = 2.0 * (80.0 + 40.0) + 2.0 * PI * 10.0;
    let corner = rim_point(r, 10.0, (80.0 + FRAC_PI_2 * 5.0) / total);
    let mid = Vec2::new(
        100.0 + 10.0 * (PI / 4.0).sin(),
        30.0 - 10.0 * (PI / 4.0).cos(),
    );
    assert!(
        near(corner, mid),
        "halfway round the top right corner: {corner:?}"
    );
    // Every point lies on the outline: never inside the box less the corners.
    for i in 0..200 {
        let p = rim_point(r, 10.0, i as f32 / 200.0);
        let on_edge = [p.x - 10.0, 110.0 - p.x, p.y - 20.0, 80.0 - p.y]
            .iter()
            .any(|d| d.abs() < 1e-3);
        let corner = [(20.0, 30.0), (100.0, 30.0), (100.0, 70.0), (20.0, 70.0)]
            .iter()
            .any(|(x, y)| ((p - Vec2::new(*x, *y)).length() - 10.0).abs() < 1e-3);
        assert!(on_edge || corner, "{p:?} is off the outline");
    }
}

#[test]
fn the_light_laps_in_eight_seconds() {
    assert_eq!(light_at(0), 0.0);
    assert_eq!(light_at(2_000), 0.25);
    assert_eq!(light_at(LAP_MS + 4_000), 0.5);
}

#[test]
fn a_light_runs_round_the_rim_only_while_she_uses_the_window_under_its_frame() {
    let mut scene = Scene::new(800, 600);
    let mut chrome = Chrome::new(ChromeTheme::default());
    let root = scene.root();
    let at = Rect::new(100.0, 80.0, 400.0, 300.0);
    let w = chrome
        .window(&mut scene, root, at, "Mail", None, false)
        .unwrap();
    let glow = chrome
        .glow(&mut scene, &w, 1.0, LitBy::Eris)
        .unwrap()
        .expect("lit");
    // While she only looks at it, or on the window the person is using, no light runs.
    assert_eq!(chrome.glow_light(&mut scene, &w, 0.6, 0.0).unwrap(), None);
    assert_eq!(chrome.glow_light(&mut scene, &w, 0.3, 0.0).unwrap(), None);
    assert_eq!(
        chrome.glow_light(&mut scene, &w, f32::NAN, 0.0).unwrap(),
        None
    );
    let light = (chrome.glow_light(&mut scene, &w, 1.0, 0.0).unwrap()).expect("runs");
    let node = lit(&scene, light);
    let brand = chrome.theme().window.glow;
    // At the start of its lap it is on the middle of the rim's top edge, past the corner.
    let radius = chrome.theme().window.radius;
    let middle = Rect::new(0.0, 0.0, 400.0, 300.0).inflate(2.25);
    let p = rim_point(middle, radius + 2.25, 0.0);
    assert_eq!(node.rect, Rect::new(p.x - 3.0, p.y - 3.0, 6.0, 6.0));
    assert!(
        (node.rect.y + 3.0 + 2.25).abs() < 1e-4,
        "on the rim, 2.25 px above the frame"
    );
    assert_eq!(node.fill, brand.into());
    assert_eq!(node.shadow.unwrap().color, brand.fade(0.9));
    // Over the glow, under the frame; the pointer goes through.
    assert_eq!(scene.children(w.group)[..3], [glow, light, w.frame]);
    assert!(!scene.node(light).unwrap().hit);
    // Two fifths of the way round it has gone past the top right corner, down the right edge.
    let later = chrome
        .glow_light(&mut scene, &w, 1.0, 0.4)
        .unwrap()
        .unwrap();
    let rect = lit(&scene, later).rect;
    assert!((rect.x + 3.0 - 402.25).abs() < 1e-3, "{rect:?}");
    assert!(
        rect.y + 3.0 > radius && rect.y + 3.0 < 300.0 - radius,
        "{rect:?}"
    );
}

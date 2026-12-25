//! What `chrome/picked.rs` draws round a window a sweep picked.

use super::*;
use crate::node::NodeKind;
use crate::theme::{ChromeTheme, Tokens};

fn ring(scene: &Scene, node: NodeId) -> RectNode {
    match &scene.node(node).unwrap().kind {
        NodeKind::Rect(rect) => *rect,
        other => panic!("the ring is a rectangle, not {other:?}"),
    }
}

#[test]
fn a_picked_window_is_ringed_just_outside_its_frame_in_the_primary() {
    let mut scene = Scene::new(800, 600);
    let mut chrome = Chrome::new(ChromeTheme::default());
    let root = scene.root();
    let at = Rect::new(100.0, 80.0, 400.0, 300.0);
    let w = chrome
        .window(&mut scene, root, at, "Mail", None, false)
        .unwrap();
    let picked = chrome.picked(&mut scene, &w, 1.0).unwrap();
    let node = ring(&scene, picked);
    // 2 px wide, from the frame's edge outward, in the window's own units: nothing over the window.
    assert_eq!(node.rect, Rect::new(-2.0, -2.0, 404.0, 304.0));
    assert_eq!(node.radius, chrome.theme().window.radius + 2.0);
    assert_eq!(node.fill, Color::TRANSPARENT.into());
    let stroke = node.stroke.unwrap();
    assert_eq!(
        (stroke.width, stroke.color),
        (PICKED, chrome.theme().window.picked)
    );
    // In the window's group, so it goes where the window goes; the pointer goes through.
    assert!(scene.children(w.group).contains(&picked));
    assert!(!scene.node(picked).unwrap().hit);
}

#[test]
fn on_a_zoomed_canvas_the_ring_stays_two_pixels_wide_on_screen() {
    let mut scene = Scene::new(800, 600);
    let mut chrome = Chrome::new(ChromeTheme::default());
    let root = scene.root();
    let at = Rect::new(0.0, 0.0, 400.0, 300.0);
    let w = chrome
        .window(&mut scene, root, at, "Mail", None, false)
        .unwrap();
    for (zoom, width) in [(0.5, 4.0), (0.25, 8.0), (2.0, 1.0)] {
        let picked = chrome.picked(&mut scene, &w, zoom).unwrap();
        let node = ring(&scene, picked);
        assert_eq!(node.stroke.unwrap().width, width, "at {zoom}");
        assert_eq!(node.rect, at.inflate(width), "at {zoom}");
    }
    // What is no zoom is 100%; past its ends, its end.
    for (zoom, width) in [(f32::NAN, 2.0), (0.0, 2.0), (0.1, 8.0), (4.0, 1.0)] {
        let picked = chrome.picked(&mut scene, &w, zoom).unwrap();
        assert_eq!(
            ring(&scene, picked).stroke.unwrap().width,
            width,
            "at {zoom}"
        );
    }
}

#[test]
fn the_ring_takes_the_themes_primary_and_a_new_theme_restyles_it() {
    let mut scene = Scene::new(800, 600);
    let mut chrome = Chrome::new(ChromeTheme::default());
    let root = scene.root();
    let at = Rect::new(0.0, 0.0, 400.0, 300.0);
    let w = chrome
        .window(&mut scene, root, at, "Mail", None, false)
        .unwrap();
    let picked = chrome.picked(&mut scene, &w, 1.0).unwrap();
    let violet: Tokens = [("primary", "#b6a3f5")].into_iter().collect();
    let violet = ChromeTheme::from_tokens(&violet);
    assert_eq!(violet.window.picked, Color::hex(0xb6a3f5));
    chrome.set_theme(&mut scene, violet);
    let stroke = ring(&scene, picked).stroke.unwrap();
    assert_eq!(stroke.color, Color::hex(0xb6a3f5));
    assert!(
        !scene.node(picked).unwrap().hit,
        "still lets the pointer through"
    );
}

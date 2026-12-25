//! What the report's picked windows draw (ADR 0565, `draw_glow.rs`): a ring just outside the frame
//! of each window a sweep picked, in the window's own group, so a zoom, a pan or a move takes it
//! along in the frame that draws the window there; on screen it is 2 px wide at any zoom.

use std::time::Instant;

use desk_compositor::glam::Vec2;
use desk_compositor::{
    ChromeTheme, Color, NodeId, NodeKind, PICKED, Rect, RectNode, Scene, TextureId,
};
use desk_wm::edits::Edit;
use serde_json::{Value, json};

use crate::compositor_window::draw::{Sources, Texture, draw};
use crate::compositor_window::hosted::Hosted;
use crate::compositor_window::report::DeskReport;
use crate::compositor_window::test_windows::side_by_side;

fn report(seq: u64, picked: Value) -> DeskReport {
    let page = json!({ "seq": seq, "width": 1440, "height": 900, "picked": picked });
    serde_json::from_value(page).unwrap()
}

/// Notes and Mail side by side on a canvas zoomed to `zoom`; the page says which a sweep picked.
fn hosted(zoom: f64, picked: Value) -> Hosted {
    let mut hosted = Hosted::new(1.0);
    hosted.wm.edit(
        1,
        &side_by_side(&[("endue.notes", "Notes"), ("endue.mail", "Mail")]),
    );
    hosted.wm.edit(
        2,
        &[Edit::Zoom {
            desktop: None,
            to: zoom,
        }],
    );
    hosted.apply(report(1, picked), Instant::now());
    hosted
}

fn no_texture(_: &str) -> Option<Texture> {
    None
}

/// The scene of `hosted`, and where it drew each window's frame on screen.
fn drawn(hosted: &Hosted) -> (Scene, Vec<(String, Rect)>) {
    let mut scene = Scene::new(1440, 900);
    let sources = Sources {
        scale: 1.0,
        page: Some((TextureId(1), (1440, 900))),
        surface: &no_texture,
        popup: &crate::compositor_window::draw_popup::none,
        web: &crate::compositor_window::draw_web::none,
        spread: None,
        map: None,
    };
    let drawn = draw(&mut scene, &ChromeTheme::default(), hosted, &sources).unwrap();
    (scene, drawn.windows)
}

/// Every group under `from` with where it puts its children, in its parent's units.
fn groups(scene: &Scene, from: NodeId, found: &mut Vec<(Vec2, NodeId)>) {
    for child in scene.children(from).to_vec() {
        if let Some(NodeKind::Group(group)) = scene.node(child).map(|n| &n.kind) {
            let at = group.transform.w_axis;
            found.push((Vec2::new(at.x, at.y), child));
            groups(scene, child, found);
        }
    }
}

/// The ring in window `id`'s own group, drawn at `zoom`, and whether it hears the pointer.
fn ring_in(
    scene: &Scene,
    windows: &[(String, Rect)],
    id: &str,
    zoom: f32,
) -> Option<(RectNode, bool)> {
    let (_, at) = windows.iter().find(|(w, _)| w == id).expect("drawn");
    let mut found = Vec::new();
    groups(scene, scene.root(), &mut found);
    // On screen the window's group lies where the window is drawn, through the zoom's group.
    let window = found
        .iter()
        .find(|(to, _)| (*to * zoom - at.min()).length() < 1e-3);
    let picked = ChromeTheme::default().window.picked;
    let ringed = |child: &NodeId| {
        let node = scene.node(*child)?;
        match &node.kind {
            NodeKind::Rect(rect)
                if rect.fill == Color::TRANSPARENT.into()
                    && rect.stroke.is_some_and(|s| s.color == picked) =>
            {
                Some((*rect, node.hit))
            }
            _ => None,
        }
    };
    scene
        .children(window.expect("its group").1)
        .iter()
        .find_map(ringed)
}

#[test]
fn a_picked_window_is_ringed_just_outside_its_frame_and_the_others_are_not() {
    let (scene, windows) = drawn(&hosted(1.0, json!(["endue.mail", "window-gone"])));
    let (_, mail) = windows.iter().find(|(w, _)| w == "endue.mail").unwrap();
    let (ring, hit) = ring_in(&scene, &windows, "endue.mail", 1.0).expect("Mail is ringed");
    // In Mail's own units, from its frame's edge outward: nothing of it lies over the window.
    let own = Rect::new(0.0, 0.0, mail.width, mail.height);
    assert_eq!(ring.rect, own.inflate(PICKED));
    assert_eq!(ring.stroke.unwrap().width, PICKED);
    assert!(!hit, "the pointer goes through");
    assert!(
        ring_of_notes(&scene, &windows, 1.0).is_none(),
        "Notes is not picked"
    );
}

fn ring_of_notes(scene: &Scene, windows: &[(String, Rect)], zoom: f32) -> Option<(RectNode, bool)> {
    ring_in(scene, windows, "endue.notes", zoom)
}

#[test]
fn on_a_zoomed_canvas_the_ring_is_drawn_with_the_window_and_two_pixels_wide_on_screen() {
    for zoom in [0.5_f32, 0.25, 2.0] {
        let (scene, windows) = drawn(&hosted(f64::from(zoom), json!(["endue.notes"])));
        let (_, notes) = windows.iter().find(|(w, _)| w == "endue.notes").unwrap();
        let (ring, _) = ring_of_notes(&scene, &windows, zoom).expect("Notes is ringed");
        let width = ring.stroke.unwrap().width;
        assert!((width * zoom - PICKED).abs() < 1e-3, "at {zoom}: {width}");
        // In the window's own units, which the zoom's group draws `zoom` times their size.
        let own = Rect::new(0.0, 0.0, notes.width / zoom, notes.height / zoom);
        let want = own.inflate(width);
        assert!((ring.rect.min() - want.min()).length() < 1e-3, "at {zoom}");
        assert!((ring.rect.width - want.width).abs() < 1e-3, "at {zoom}");
        assert!((ring.rect.height - want.height).abs() < 1e-3, "at {zoom}");
        assert!(
            ring_in(&scene, &windows, "endue.mail", zoom).is_none(),
            "at {zoom}"
        );
    }
}

#[test]
fn a_report_that_picks_nothing_rings_nothing() {
    let mut hosted = hosted(1.0, json!(["endue.notes", "endue.mail"]));
    let (scene, windows) = drawn(&hosted);
    assert!(ring_in(&scene, &windows, "endue.mail", 1.0).is_some());
    assert!(ring_of_notes(&scene, &windows, 1.0).is_some());
    hosted.apply(report(2, json!([])), Instant::now());
    let (scene, windows) = drawn(&hosted);
    assert!(ring_in(&scene, &windows, "endue.mail", 1.0).is_none());
    assert!(ring_of_notes(&scene, &windows, 1.0).is_none());
    let quiet: DeskReport =
        serde_json::from_value(json!({ "seq": 3, "width": 1440, "height": 900 })).unwrap();
    assert!(quiet.picked.is_empty(), "an older page's report picks none");
}

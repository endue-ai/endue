//! A zoomed canvas drawn and heard (ADR 0550): a normal window drawn through the zoom about the
//! screen's corner, its app and the page's parts of it heard at their own points there; where it
//! lies at 100%, nothing of it.

use std::time::{Duration, Instant};

use desk_compositor::glam::Vec2;
use desk_compositor::input::Target;
use desk_compositor::{ChromeTheme, Scene, TextureId, hit_test};
use desk_wm::edits::Edit;
use serde_json::json;

use crate::compositor_window::PAGE;
use crate::compositor_window::draw::{Drawn, Sources, Texture, draw};
use crate::compositor_window::hosted::Hosted;
use crate::compositor_window::report::DeskReport;
use crate::compositor_window::test_windows::side_by_side;

/// Notes' window at 104,190 on a 1440 × 900 app, its canvas zoomed to `zoom`.
fn zoomed_to(zoom: f64) -> Hosted {
    let report: DeskReport = serde_json::from_value(json!({
        "seq": 1, "width": 1440, "height": 900, "applied": 2,
        "frames": [{ "app": "endue.notes", "host": "main.endue-notes",
            "src": "desk-app-surface://main.endue-notes/index.html", "loads": 1, "state": "live" }],
    }))
    .unwrap();
    let mut hosted = Hosted::new(1.0);
    hosted
        .wm
        .edit(1, &side_by_side(&[("endue.notes", "Notes")]));
    hosted.wm.edit(
        2,
        &[Edit::Zoom {
            desktop: None,
            to: zoom,
        }],
    );
    let now = Instant::now();
    hosted.apply(report, now);
    // The page has been quiet long enough to have painted what it laid out: Notes's parts are
    // drawn with Notes.
    hosted.tick(now + Duration::from_millis(desk_wm::host::QUIET_MS as u64 + 50));
    hosted
}

fn textures(surface: &str) -> Option<Texture> {
    (surface == "main.endue-notes").then_some((TextureId(2), (400, 263)))
}

fn drawn(hosted: &Hosted) -> (Scene, Drawn) {
    let mut scene = Scene::new(1440, 900);
    let from = Sources {
        scale: 1.0,
        page: Some((TextureId(1), (1440, 900))),
        surface: &textures,
        popup: &crate::compositor_window::draw_popup::none,
        web: &crate::compositor_window::draw_web::none,
        spread: None,
        map: None,
    };
    let drawn = draw(&mut scene, &ChromeTheme::default(), hosted, &from).unwrap();
    (scene, drawn)
}

/// What the pointer at screen point `at` reaches, and at which of its own points.
fn heard((scene, drawn): &(Scene, Drawn), at: Vec2) -> Option<(String, Vec2)> {
    let hit = hit_test(scene, at)?;
    let t: &Target = &drawn.shown.iter().find(|(node, _)| *node == hit.node)?.1;
    Some((t.surface.clone(), t.origin + hit.local_point * t.per_unit))
}

#[test]
fn a_normal_window_is_drawn_and_heard_where_the_zoom_puts_it() {
    let hosted = zoomed_to(0.5);
    let plan = hosted.plan().unwrap();
    assert_eq!(plan.zoom, 0.5);
    let window = plan.window("endue.notes").unwrap();
    assert_eq!(
        (window.rect.x, window.rect.y),
        (104.0, 190.0),
        "laid out as at 100%"
    );
    let made = drawn(&hosted);
    let (_, frame) = made
        .1
        .windows
        .iter()
        .find(|(id, _)| id == "endue.notes")
        .unwrap();
    assert_eq!((frame.x, frame.y), (52.0, 95.0), "drawn at half");
    // The app at its own point: 115,241 at 100% (its body from 105,227) is 57.5,120.5 now.
    let (surface, at) = heard(&made, Vec2::new(57.5, 120.5)).unwrap();
    assert_eq!(surface, "main.endue-notes");
    assert!(at.distance(Vec2::new(10.0, 14.0)) < 1e-3, "{at}");
    // The title bar's icon, which the page draws at 122,210: the page hears it there.
    let (surface, at) = heard(&made, Vec2::new(61.0, 105.0)).unwrap();
    assert_eq!(surface, PAGE);
    assert!(at.distance(Vec2::new(122.0, 210.0)) < 1e-3, "{at}");
    // Where the window lies at 100%, the desk's page alone, at that point.
    let (surface, at) = heard(&made, Vec2::new(400.0, 400.0)).unwrap();
    assert_eq!(surface, PAGE);
    assert!(at.distance(Vec2::new(400.0, 400.0)) < 1e-3, "{at}");
}

#[test]
fn at_100_the_window_is_drawn_as_before() {
    let made = drawn(&zoomed_to(1.0));
    let (_, frame) = made
        .1
        .windows
        .iter()
        .find(|(id, _)| id == "endue.notes")
        .unwrap();
    assert_eq!((frame.x, frame.y), (104.0, 190.0));
    assert!(made.1.zoomed.is_empty());
    let (surface, at) = heard(&made, Vec2::new(115.0, 241.0)).unwrap();
    assert_eq!(
        (surface.as_str(), at),
        ("main.endue-notes", Vec2::new(10.0, 14.0))
    );
}

#[test]
fn a_middle_pan_moves_the_canvas_by_each_move_once_past_a_click() {
    use super::MiddlePan;
    use desk_wm::Offset;
    let mut pan = MiddlePan::new();
    let at = Offset::new(10.0, 20.0);
    // Under the click's reach, nothing pans: a release now is a click.
    assert_eq!(pan.moved(1.0, 1.0, "1", at, 1.0), None);
    assert_eq!(pan.moved(1.0, 0.0, "1", at, 1.0), None);
    assert!(!pan.started);
    // Past it, the canvas takes every move so far, then each move as it comes.
    assert_eq!(
        pan.moved(2.0, 1.0, "1", at, 1.0),
        Some(Offset::new(14.0, 22.0))
    );
    assert!(pan.started);
    // From its own pan, not the one rounded to device pixels.
    let rounded = Offset::new(14.0, 22.0);
    assert_eq!(
        pan.moved(0.25, -0.5, "1", rounded, 1.0),
        Some(Offset::new(14.25, 21.5))
    );
    // On a canvas zoomed to 50%, a point of the mouse is two of the canvas.
    assert_eq!(
        pan.moved(1.0, 1.0, "1", rounded, 0.5),
        Some(Offset::new(16.25, 23.5))
    );
    // Another desktop in front: from its own pan.
    let other = Offset::new(-100.0, 0.0);
    assert_eq!(
        pan.moved(5.0, 0.0, "2", other, 1.0),
        Some(Offset::new(-95.0, 0.0))
    );
}

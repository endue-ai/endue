//! ADR 0460: each agent at work draws a dashed link from its face to each window it looks at, from
//! the rim of a round face, to the window as it is drawn.

use std::time::Instant;

use desk_compositor::glam::Vec2;
use desk_compositor::{ChromeTheme, NodeKind, Rect, Scene, TextureId};
use serde_json::{Value, json};

use super::{centre, source};
use crate::compositor_window::draw::{Sources, Texture, draw};
use crate::compositor_window::hosted::Hosted;
use crate::compositor_window::report::DeskReport;
use crate::compositor_window::test_windows::side_by_side;

/// Notes at (104,190, 381 × 261) and Mail beside it at 497,190, and `links` in the page's report.
fn hosted(links: Value) -> Hosted {
    let frame = |app: &str, host: &str| {
        json!({ "app": app, "host": host, "src": format!("desk-app-surface://{host}/i.html"),
            "loads": 1, "state": "live" })
    };
    let report: DeskReport = serde_json::from_value(json!({
        "seq": 1, "width": 1440, "height": 900, "applied": 1,
        "frames": [frame("endue.notes", "main.endue-notes"), frame("endue.mail", "main.endue-mail")],
        "talkLinks": links,
    }))
    .unwrap();
    let mut hosted = Hosted::new(1.0);
    let windows = side_by_side(&[("endue.notes", "Notes"), ("endue.mail", "Mail")]);
    hosted.wm.edit(1, &windows);
    hosted.apply(report, Instant::now());
    hosted
}

fn textures(surface: &str) -> Option<Texture> {
    match surface {
        "main.endue-notes" => Some((TextureId(2), (381, 261))),
        "main.endue-mail" => Some((TextureId(3), (381, 261))),
        _ => None,
    }
}

/// What `hosted` draws: each window's frame as drawn, by id; the centres of the links' rings (on
/// their windows) and dots (on their faces); and how many nodes the desk holds.
struct Links {
    windows: Vec<(String, Rect)>,
    rings: Vec<Vec2>,
    dots: Vec<Vec2>,
    nodes: usize,
}

fn drawn(hosted: &Hosted) -> Links {
    let mut scene = Scene::new(1440, 900);
    let sources = Sources {
        scale: 1.0,
        page: Some((TextureId(1), (1440, 900))),
        surface: &textures,
        popup: &crate::compositor_window::draw_popup::none,
        web: &crate::compositor_window::draw_web::none,
        spread: None,
        map: None,
    };
    let drawn = draw(&mut scene, &ChromeTheme::default(), hosted, &sources).unwrap();
    let desk = scene.children(scene.root())[0];
    let (mut rings, mut dots) = (Vec::new(), Vec::new());
    for id in scene.children(desk) {
        let Some(node) = scene.node(*id) else {
            continue;
        };
        let NodeKind::Rect(r) = &node.kind else {
            continue;
        };
        let at = r.rect.min() + Vec2::new(r.rect.width, r.rect.height) * 0.5;
        match (node.hit, r.radius, r.stroke.is_some()) {
            (false, 4.0, true) => rings.push(at),
            (false, 2.5, false) => dots.push(at),
            _ => {}
        }
    }
    let nodes = scene.children(desk).len();
    Links {
        windows: drawn.windows,
        rings,
        dots,
        nodes,
    }
}

/// A link from a face at `from` (x, y, w, h) to `window`.
fn link(window: &str, from: [f64; 4], round: bool) -> Value {
    let [x, y, w, h] = from;
    json!({ "window": window, "from": { "x": x, "y": y, "w": w, "h": h }, "round": round,
        "lit": true })
}

/// Whether `p` lies on the edge of `r`.
fn on_edge(p: Vec2, r: Rect) -> bool {
    let near = |a: f32, b: f32| (a - b).abs() < 0.01;
    let inside = |v: f32, lo: f32, len: f32| v >= lo - 0.01 && v <= lo + len + 0.01;
    ((near(p.x, r.x) || near(p.x, r.x + r.width)) && inside(p.y, r.y, r.height))
        || ((near(p.y, r.y) || near(p.y, r.y + r.height)) && inside(p.x, r.x, r.width))
}

#[test]
fn a_round_face_sends_its_link_from_its_rim_facing_the_window() {
    // A face taller than wide: its circle is as wide as the face.
    let face = Rect::new(100.0, 600.0, 48.0, 64.0);
    let window = Rect::new(400.0, 100.0, 300.0, 200.0);
    let (mid, radius) = (centre(face), 24.0);
    let start = source(face, true, window);
    assert!(
        (start.distance(mid) - radius).abs() < 0.01,
        "on its circle: {start}"
    );
    let facing = (centre(window) - mid).normalize();
    assert!(
        ((start - mid) / radius).distance(facing) < 1e-3,
        "facing the window: {start}"
    );
    // A face that is no circle sends it from its box.
    let square = source(face, false, window);
    assert!(on_edge(square, face), "{square}");
    assert!(
        square.distance(mid) > radius + 1.0,
        "past the circle: {square}"
    );
    // A window centred on the face: from the top of its rim.
    let over = Rect::new(24.0, 532.0, 200.0, 200.0);
    assert_eq!(source(face, true, over), mid - Vec2::Y * radius);
}

#[test]
fn each_link_of_a_report_is_drawn_from_its_face_to_its_own_window() {
    // One round face below both windows looks at each of them.
    let face = [440.0, 700.0, 48.0, 48.0];
    let links = drawn(&hosted(json!([
        link("endue.notes", face, true),
        link("endue.mail", face, true),
    ])));
    let frame = |id: &str| links.windows.iter().find(|(w, _)| w == id).unwrap().1;
    let (notes, mail) = (frame("endue.notes"), frame("endue.mail"));
    assert_eq!(links.rings.len(), 2, "a ring on each window");
    assert_eq!(links.dots.len(), 2, "a dot on the face for each");
    assert!(
        on_edge(links.rings[0], notes),
        "{} on {notes:?}",
        links.rings[0]
    );
    assert!(
        on_edge(links.rings[1], mail),
        "{} on {mail:?}",
        links.rings[1]
    );
    // Each leaves the face's rim facing its own window.
    let mid = Vec2::new(464.0, 724.0);
    for (dot, window) in links.dots.iter().zip([notes, mail]) {
        assert!((dot.distance(mid) - 24.0).abs() < 0.01, "on the rim: {dot}");
        let facing = (centre(window) - mid).normalize();
        assert!(((*dot - mid) / 24.0).distance(facing) < 1e-3, "{dot}");
    }
}

#[test]
fn a_link_to_a_window_not_drawn_draws_nothing() {
    let none = drawn(&hosted(json!([])));
    assert!(none.rings.is_empty() && none.dots.is_empty());
    // A window that is not on the desk in front, or no window at all.
    let away = drawn(&hosted(json!([link(
        "endue.calendar",
        [440.0, 700.0, 48.0, 48.0],
        true
    )])));
    assert!(away.rings.is_empty() && away.dots.is_empty());
    assert_eq!(away.nodes, none.nodes, "not a dash of it");
    // Beside it, a link to a window that is drawn still is.
    let one = drawn(&hosted(json!([
        link("endue.calendar", [440.0, 700.0, 48.0, 48.0], true),
        link("endue.notes", [440.0, 700.0, 48.0, 48.0], false),
    ])));
    assert_eq!((one.rings.len(), one.dots.len()), (1, 1));
}

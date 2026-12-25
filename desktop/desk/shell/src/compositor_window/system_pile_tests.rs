//! The page's pixels over a pile of windows are drawn once: a soft shadow of the page's (a bar's
//! tooltip, a popover) lying over windows that overlap darkened once a window under it, near
//! black over a pile of them.

use std::time::{Duration, Instant};

use desk_compositor::glam::Vec2;
use desk_compositor::{ChromeTheme, NodeId, NodeKind, Scene, TextureId};
use desk_wm::Rect;
use desk_wm::edits::Edit;
use desk_wm::interact::Geometry;
use serde_json::json;

use super::covered;
use crate::compositor_window::draw::{Sources, Texture, draw};
use crate::compositor_window::hosted::Hosted;
use crate::compositor_window::report::DeskReport;

const PAGE: TextureId = TextureId(1);

/// The area of `rects`, and whether any two of them overlap.
fn area_and_overlap(rects: &[Rect]) -> (f64, bool) {
    let area = rects.iter().map(|r| r.w * r.h).sum();
    let overlap =
        (rects.iter().enumerate()).any(|(i, a)| rects[i + 1..].iter().any(|b| a.overlaps(b)));
    (area, overlap)
}

#[test]
fn what_lies_over_windows_that_overlap_is_one_box_a_pixel() {
    let piece = Rect::new(0.0, 0.0, 100.0, 100.0);
    let windows = [
        Rect::new(10.0, 10.0, 50.0, 50.0),
        Rect::new(30.0, 30.0, 50.0, 50.0),
        Rect::new(20.0, 20.0, 50.0, 50.0),
        Rect::new(200.0, 0.0, 10.0, 10.0),
    ];
    let over = covered(piece, &windows);
    let (area, overlap) = area_and_overlap(&over);
    assert!(!overlap, "{over:?}");
    // The union of the three: 50² each, less what they share.
    let union = 50.0 * 50.0 * 3.0 - (40.0 * 40.0 + 30.0 * 30.0 + 40.0 * 40.0) + 30.0 * 30.0;
    assert_eq!(area, union);
    assert!(covered(piece, &windows[3..]).is_empty(), "past the piece");
}

/// Two app windows, the second over the first's right half.
fn piled() -> Hosted {
    let frame = |app: &str| {
        let host = format!("main.{}", app.replace('.', "-"));
        json!({ "app": app, "host": host, "src": format!("desk-app-surface://{host}/i.html"),
            "loads": 1, "state": "live" })
    };
    let report: DeskReport = serde_json::from_value(json!({
        "seq": 1, "width": 1280, "height": 800, "applied": 1,
        "frames": [frame("endue.notes"), frame("endue.files")]
    }))
    .unwrap();
    let edits: Vec<Edit> = [("endue.notes", 100.0), ("endue.files", 300.0)]
        .into_iter()
        .flat_map(|(id, x)| {
            let geometry = Geometry {
                id: id.into(),
                x,
                y: 200.0,
                w: 400.0,
                h: 300.0,
                floating: None,
                fill: None,
                restore: None,
            };
            let adopt = Edit::Adopt {
                id: id.into(),
                title: id.into(),
                window: None,
            };
            [adopt, Edit::SetGeometry { geometry }]
        })
        .collect();
    let mut hosted = Hosted::new(1.0);
    hosted.wm.edit(1, &edits);
    let now = Instant::now();
    hosted.apply(report, now);
    hosted.tick(now + Duration::from_millis(desk_wm::host::QUIET_MS as u64 + 50));
    hosted
}

fn textures(surface: &str) -> Option<Texture> {
    match surface {
        "main.endue-notes" => Some((TextureId(2), (400, 270))),
        "main.endue-files" => Some((TextureId(3), (400, 270))),
        _ => None,
    }
}

/// How many times the page's pixels are drawn at `at`: not counting the page under everything,
/// which is unseen and only takes the pointer.
fn page_drawn_at(scene: &Scene, id: NodeId, at: Vec2) -> usize {
    let Some(node) = scene.node(id) else {
        return 0;
    };
    let own = match &node.kind {
        NodeKind::Surface(s) if s.texture == PAGE && s.opacity > 0.0 && s.rect.contains(at) => 1,
        _ => 0,
    };
    let children = scene.children(id).to_vec();
    own + (children.into_iter())
        .map(|c| page_drawn_at(scene, c, at))
        .sum::<usize>()
}

#[test]
fn the_page_over_two_windows_that_overlap_is_drawn_once() {
    let hosted = piled();
    assert_eq!(hosted.plan().unwrap().windows.len(), 2);
    let mut scene = Scene::new(1280, 800);
    let sources = Sources {
        scale: 1.0,
        page: Some((PAGE, (1280, 800))),
        surface: &textures,
        popup: &crate::compositor_window::draw_popup::none,
        web: &crate::compositor_window::draw_web::none,
        spread: None,
        map: None,
    };
    draw(&mut scene, &ChromeTheme::default(), &hosted, &sources).unwrap();
    let root = scene.root();
    // In both windows' bodies, where a tooltip's shadow over them would lie.
    assert_eq!(page_drawn_at(&scene, root, Vec2::new(420.0, 400.0)), 1);
    // In one window's, and over the wallpaper.
    assert_eq!(page_drawn_at(&scene, root, Vec2::new(200.0, 400.0)), 1);
    assert_eq!(page_drawn_at(&scene, root, Vec2::new(1000.0, 700.0)), 1);
}

//! #252, ADR 0211: while a window is resized its pictures (its own page's, its pane's app's)
//! come in old and new sizes in any order. The window is drawn at its own page's picture's size,
//! frame and picture together, from the corner of its place the resize left where it was (the top
//! left unless its top or left edge moved, `draw_anchor.rs`); its pane's app lies in the frame
//! as drawn, cropped or padded with the window's fill; neither is stretched, and the title keeps
//! clear of the page's tools. A window drawn from its own page waits for no paint of the desk's
//! page to be placed.

use std::time::Instant;

use desk_compositor::glam::Vec2;
use desk_compositor::{ChromeTheme, NodeId, NodeKind, Rect, Scene, TextNode, TextureId};
use serde_json::json;

use super::tests::{hosted_at, sources, surface_of};
use super::{Sources, Texture, draw};
use crate::compositor_window::report::DeskReport;

const SCALE: f32 = 2.0;
const OWN: TextureId = TextureId(5);
const PANE: TextureId = TextureId(2);

/// The first text `text` under `id`, and where its groups put it.
fn text_of(scene: &Scene, id: NodeId, text: &str) -> Option<(Vec2, TextNode)> {
    scene
        .children(id)
        .iter()
        .find_map(|child| match &scene.node(*child)?.kind {
            NodeKind::Group(g) => text_of(scene, *child, text)
                .map(|(at, t)| (at + g.transform.w_axis.truncate().truncate(), t)),
            NodeKind::Text(t) if &*t.text == text => Some((Vec2::ZERO, t.clone())),
            _ => None,
        })
}

/// Where `texture` is drawn, in CSS px, checked to hold one texel per device pixel: never stretched.
fn unstretched(scene: &Scene, texture: TextureId, (tw, th): (u32, u32)) -> Rect {
    let (at, node) = surface_of(scene, scene.root(), texture).expect("drawn");
    let texels = (node.uv.width * tw as f32, node.uv.height * th as f32);
    let pixels = (node.rect.width * SCALE, node.rect.height * SCALE);
    assert!(
        (texels.0 - pixels.0).abs() < 1e-2 && (texels.1 - pixels.1).abs() < 1e-2,
        "{texture:?} {tw}x{th}: {texels:?} texels on {pixels:?} pixels"
    );
    assert_eq!(
        (node.uv.x, node.uv.y),
        (0.0, 0.0),
        "from the picture's top left"
    );
    Rect::new(
        at.x + node.rect.x,
        at.y + node.rect.y,
        node.rect.width,
        node.rect.height,
    )
}

#[test]
fn a_resize_draws_the_window_at_its_pictures_size_and_its_panes_cropped_never_stretched() {
    let hosted = hosted_at("live", f64::from(SCALE));
    let theme = ChromeTheme::default();
    let plan = hosted.plan().unwrap();
    let notes = plan.window("endue.notes").unwrap();
    let (r, body) = (notes.rect, notes.panes[0].body);
    let (_, end) = notes.title_insets();
    let px = |w: f64, h: f64| ((w * 2.0).round() as u32, (h * 2.0).round() as u32);
    let (fit, pane) = (px(r.w, r.h), px(body.w, body.h));
    // Its own page's and its pane's pictures: fitting, from before a shrink (larger), from before
    // a growth (smaller), narrower but taller, and fitting again.
    let sizes = [
        (fit, pane),
        (
            px(r.w + 150.0, r.h + 90.0),
            px(body.w + 150.0, body.h + 90.0),
        ),
        (
            px(r.w - 120.0, r.h - 80.0),
            px(body.w - 120.0, body.h - 80.0),
        ),
        (px(r.w - 60.0, r.h + 40.0), px(body.w - 60.0, body.h + 40.0)),
        (px(r.w + 150.0, r.h + 90.0), pane),
        (fit, px(body.w - 120.0, body.h - 80.0)),
        (fit, pane),
    ];
    for (own, app) in sizes {
        let textures = |surface: &str| -> Option<Texture> {
            match surface {
                "window:endue.notes" => Some((OWN, own)),
                "main.endue-notes" => Some((PANE, app)),
                _ => None,
            }
        };
        let from = Sources {
            scale: SCALE,
            ..sources(&textures)
        };
        let mut scene = Scene::new(2880, 1800);
        let made = draw(&mut scene, &theme, &hosted, &from).unwrap();
        let shown = unstretched(&scene, OWN, own);
        let (w, h) = (own.0 as f32 / SCALE, own.1 as f32 / SCALE);
        let whole = Rect::new(r.x as f32, r.y as f32, w, h);
        assert_eq!(shown, whole, "{own:?}: whole, from the window's top left");
        let framed = made.placed.iter().find(|(s, _)| s == "window:endue.notes");
        assert_eq!(
            framed.map(|(_, at)| *at),
            Some(whole),
            "{own:?}: the window's frame is its picture's size"
        );
        let (bx, by) = (body.x as f32, body.y as f32);
        let drawn = unstretched(&scene, PANE, app);
        assert_eq!(
            (drawn.x, drawn.y),
            (bx, by),
            "{app:?}: at the pane's top left"
        );
        // The pane lies in the frame as drawn: its border in from the frame's right and bottom.
        let (pw, ph) = (app.0 as f32 / SCALE, app.1 as f32 / SCALE);
        let pane = (
            body.w as f32 + (w - r.w as f32),
            body.h as f32 + (h - r.h as f32),
        );
        assert_eq!(
            (drawn.width, drawn.height),
            (pw.min(pane.0), ph.min(pane.1)),
            "{app:?}: cropped to the pane the frame has"
        );
        // The title ends before the tools, which are where the picture ends.
        let (at, title) = text_of(&scene, scene.root(), "Notes").expect("its title");
        let right = at.x + title.rect.x + title.rect.width;
        let tools = r.x as f32 + shown.width - (end as f32 - theme.window.padding);
        assert!(
            right <= tools + 1e-3,
            "{own:?}: the title ends at {right}, the tools at {tools}"
        );
    }
}

#[test]
fn an_edge_snap_moves_and_resizes_the_frame_even_if_the_window_page_has_not_repainted() {
    let mut hosted = hosted_at("live", f64::from(SCALE));
    let name = "endue.notes";
    let now = Instant::now();
    let old = hosted.plan().unwrap().window(name).unwrap().rect;
    let texture = (
        OWN,
        ((old.w as f32 * SCALE) as u32, (old.h as f32 * SCALE) as u32),
    );
    let textures = |surface: &str| (surface == "window:endue.notes").then_some(texture);
    let from = Sources {
        scale: SCALE,
        ..sources(&textures)
    };

    hosted.hold_clock(Some(0.0));
    hosted.wm.run(
        &desk_wm::interact::Op::Snap {
            fill: desk_wm::Fill::BottomRight,
        },
        Some(name),
    );
    hosted.replan(now);
    let mut scene = Scene::new(2880, 1800);
    let theme = ChromeTheme::default();
    let at = |hosted: &crate::compositor_window::hosted::Hosted, scene: &mut Scene| {
        let made = draw(scene, &theme, hosted, &from).unwrap();
        let (_, frame) = made.windows.iter().find(|(id, _)| id == name).unwrap();
        let (offset, picture) = surface_of(scene, scene.root(), OWN).expect("window picture");
        assert_eq!(*frame, picture.rect.translate(offset));
        *frame
    };
    assert_eq!(at(&hosted, &mut scene), super::rect(old));
    hosted.hold_clock(Some(50.0));
    hosted.replan(now);
    let midway = at(&hosted, &mut scene);
    assert!(midway.x > old.x as f32 && midway.width > old.w as f32);
    hosted.hold_clock(Some(hosted.wm.motion().base));
    hosted.replan(now);
    let rail = hosted.wm.page().rail_shown(hosted.wm.page().here());
    let part = desk_wm::snap_rect(desk_wm::Fill::BottomRight, 1440.0, 900.0, rail);
    assert_eq!(at(&hosted, &mut scene), super::rect(part));

    // Resizing the containing app after the snap uses the page's painted size again.
    let report: DeskReport = serde_json::from_value(json!({
        "seq": 2, "width": 1280, "height": 800,
    }))
    .unwrap();
    hosted.apply(report, now);
    let resized = at(&hosted, &mut scene);
    assert_eq!(
        (resized.width, resized.height),
        (old.w as f32, old.h as f32)
    );
}

/// Notes given `rect` by an edit of the runtime's, which the page reports it took.
fn place_notes(
    hosted: &mut crate::compositor_window::hosted::Hosted,
    seq: u64,
    rect: desk_wm::Rect,
) {
    let geometry = desk_wm::interact::Geometry {
        id: "endue.notes".into(),
        x: rect.x,
        y: rect.y,
        w: rect.w,
        h: rect.h,
        floating: None,
        fill: None,
        restore: None,
    };
    hosted
        .wm
        .edit(seq, &[desk_wm::edits::Edit::SetGeometry { geometry }]);
    let report: DeskReport = serde_json::from_value(json!({
        "seq": seq, "width": 1440, "height": 900, "applied": 1000,
        "frames": [{ "app": "endue.notes", "host": "main.endue-notes",
            "src": "desk-app-surface://main.endue-notes/index.html", "loads": 1, "state": "live" }],
    }))
    .unwrap();
    hosted.apply(report, Instant::now());
}

/// A window stretched up and to the left showed its old picture at the new corner: its bottom and
/// right edges, which the person holds still, jumped by the resize until the page painted.
#[test]
fn a_window_grown_by_its_top_left_corner_keeps_its_bottom_right_until_its_page_paints() {
    let mut hosted = hosted_at("live", f64::from(SCALE));
    let theme = ChromeTheme::default();
    // Somewhere with room up and to the left, then the scene laid out, as `compose` does.
    place_notes(
        &mut hosted,
        2,
        desk_wm::Rect::new(400.0, 300.0, 380.0, 260.0),
    );
    let r = hosted.plan().unwrap().window("endue.notes").unwrap().rect;
    assert_eq!((r.x, r.y, r.w, r.h), (400.0, 300.0, 380.0, 260.0));
    let was = hosted.plan().unwrap().window("endue.notes").unwrap().panes[0].body;
    hosted.follow_anchors();
    place_notes(
        &mut hosted,
        3,
        desk_wm::Rect::new(280.0, 220.0, 500.0, 340.0),
    );
    hosted.follow_anchors();
    let px = |w: f64, h: f64| ((w * 2.0).round() as u32, (h * 2.0).round() as u32);
    let now = hosted.plan().unwrap().window("endue.notes").unwrap().panes[0].body;
    // Its own page still shows the size it had; its pane's app has painted the new one already.
    let (own, app) = (px(380.0, 260.0), px(now.w, now.h));
    let textures = |surface: &str| -> Option<Texture> {
        match surface {
            "window:endue.notes" => Some((OWN, own)),
            "main.endue-notes" => Some((PANE, app)),
            _ => None,
        }
    };
    let from = Sources {
        scale: SCALE,
        ..sources(&textures)
    };
    let mut scene = Scene::new(2880, 1800);
    let made = draw(&mut scene, &theme, &hosted, &from).unwrap();
    let before = Rect::new(400.0, 300.0, 380.0, 260.0);
    let frame = made.windows.iter().find(|(id, _)| id == "endue.notes");
    assert_eq!(
        frame.map(|(_, at)| *at),
        Some(before),
        "where it was: its bottom right corner has not moved"
    );
    assert_eq!(unstretched(&scene, OWN, own), before);
    // Its pane's app lies in the frame as drawn, cut where the frame ends: nothing past it.
    let pane = unstretched(&scene, PANE, app);
    assert_eq!(
        (pane.x, pane.y, pane.width, pane.height),
        (was.x as f32, was.y as f32, was.w as f32, was.h as f32),
        "the pane the old frame had"
    );
    // Once its page paints the new size, the window is drawn as placed.
    let fit = px(500.0, 340.0);
    let textures = |surface: &str| -> Option<Texture> {
        match surface {
            "window:endue.notes" => Some((OWN, fit)),
            "main.endue-notes" => Some((PANE, app)),
            _ => None,
        }
    };
    let from = Sources {
        scale: SCALE,
        ..sources(&textures)
    };
    let made = draw(&mut scene, &theme, &hosted, &from).unwrap();
    let frame = made.windows.iter().find(|(id, _)| id == "endue.notes");
    assert_eq!(
        frame.map(|(_, at)| *at),
        Some(Rect::new(280.0, 220.0, 500.0, 340.0))
    );
}

#[test]
fn a_window_with_its_own_page_is_placed_where_its_dom_has_it_without_waiting_for_the_desks_page() {
    let laid_at = |own: bool| {
        let mut hosted = hosted_at("live", 1.0);
        if own {
            hosted.own_pages(["endue.notes".to_owned()].into());
        }
        let r = hosted.plan().unwrap().window("endue.notes").unwrap().rect;
        let report: DeskReport = serde_json::from_value(json!({
            "seq": 2, "width": 1440, "height": 900,
            "frames": [{ "app": "endue.notes", "host": "main.endue-notes",
                "src": "desk-app-surface://main.endue-notes/index.html", "loads": 1, "state": "live" }],
            "held": { "window": "endue.notes", "x": r.x, "y": r.y, "w": r.w + 120.0, "h": r.h + 80.0 },
        }))
        .unwrap();
        hosted.apply(report, Instant::now());
        let w = hosted
            .plan()
            .unwrap()
            .window("endue.notes")
            .unwrap()
            .clone();
        (desk_wm::Rect::new(r.x, r.y, r.w + 120.0, r.h + 80.0), w)
    };
    let (grown, own) = laid_at(true);
    assert_eq!(own.page, grown, "where its DOM has it, at once");
    assert!(!own.page_parts.is_empty());
    // A window the desk's page draws waits for that page's paints (or its quiet) to show it.
    let (_, drawn) = laid_at(false);
    assert!(
        drawn.page_parts.is_empty(),
        "not painted yet: {:?}",
        drawn.page_parts
    );
}

/// The page has reported one resize while the window texture alternates between older sizes: an
/// agent's link from its round face (ADR 0460) lands where the window is pictured.
#[test]
fn an_agents_link_ring_lands_on_the_pictured_edge_through_each_resize() {
    let mut hosted = hosted_at("live", f64::from(SCALE));
    place_notes(
        &mut hosted,
        2,
        desk_wm::Rect::new(400.0, 160.0, 500.0, 360.0),
    );
    let mut report = hosted.report().unwrap().clone();
    report.seq += 1;
    report.talk_links = vec![crate::compositor_window::report::TalkLink {
        window: "endue.notes".into(),
        from: desk_wm::Rect::new(626.0, 800.0, 48.0, 48.0),
        round: true,
        lit: false,
    }];
    hosted.apply(report, Instant::now());
    let theme = ChromeTheme::default();
    for h in [260, 420, 210, 360] {
        let texture = |host: &str| (host == "window:endue.notes").then_some((OWN, (1000, h * 2)));
        let source = Sources {
            scale: SCALE,
            ..sources(&texture)
        };
        let mut scene = Scene::new(2880, 1800);
        let drawn = draw(&mut scene, &theme, &hosted, &source).unwrap();
        let frame = drawn
            .windows
            .iter()
            .find(|(id, _)| id == "endue.notes")
            .unwrap()
            .1;
        let desk = scene.children(scene.root())[0];
        let ring = scene
            .children(desk)
            .iter()
            .find_map(|id| {
                let node = scene.node(*id)?;
                match &node.kind {
                    NodeKind::Rect(r) if !node.hit && r.radius == 4.0 && r.stroke.is_some() => {
                        Some(r.rect)
                    }
                    _ => None,
                }
            })
            .expect("visible link ring");
        assert_eq!(ring.y + ring.height / 2.0, frame.y + frame.height);
        assert_eq!(frame.height, h as f32);
    }
}

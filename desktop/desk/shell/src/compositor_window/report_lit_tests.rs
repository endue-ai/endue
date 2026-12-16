//! What the report's lit windows draw (ADR 0271): a glow around the frame of each window Eris is
//! at, as bright as the page says, in the window's own group and under its frame, so it goes
//! where the window goes and under whatever lies over the window; and the light running round the
//! rim of one she uses, while the page lets it run (ADR 0760, `draw_glow.rs`).

use std::time::Instant;

use desk_compositor::glam::Vec2;
use desk_compositor::{
    ChromeTheme, Color, LitBy, NodeId, NodeKind, Rect, RectNode, Scene, TextureId, rim_point,
};
use serde_json::{Value, json};

use super::DeskReport;
use crate::compositor_window::draw::{Sources, Texture, draw};
use crate::compositor_window::hosted::Hosted;

fn report(seq: u64, lit: Value) -> DeskReport {
    lighted(seq, lit, false)
}

/// The same, the page letting the light run round a rim she uses or not.
fn lighted(seq: u64, lit: Value, light: bool) -> DeskReport {
    let page = json!({ "seq": seq, "width": 1440, "height": 900, "lit": lit, "light": light });
    serde_json::from_value(page).unwrap()
}

/// Notes and Mail on the desk, each in a window of its own; the page says which Eris is at.
fn hosted(lit: Value) -> Hosted {
    let mut hosted = Hosted::new(1.0);
    let adopt = |id: &str, title: &str| desk_wm::edits::Edit::Adopt {
        id: id.into(),
        title: title.into(),
        window: None,
    };
    let both = [adopt("endue.notes", "Notes"), adopt("endue.mail", "Mail")];
    hosted.wm.edit(1, &both);
    hosted.apply(report(1, lit), Instant::now());
    hosted
}

fn no_texture(_: &str) -> Option<Texture> {
    None
}

/// The scene of `hosted`, and where it drew each window's frame.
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

/// Every group under `from` with where it puts its children.
fn groups(scene: &Scene, from: NodeId, found: &mut Vec<(Vec2, NodeId)>) {
    for child in scene.children(from).to_vec() {
        if let Some(NodeKind::Group(group)) = scene.node(child).map(|n| &n.kind) {
            let at = group.transform.w_axis;
            found.push((Vec2::new(at.x, at.y), child));
            groups(scene, child, found);
        }
    }
}

/// What lies at the bottom of window `id`'s group: its glow where it has one, else its frame.
fn under(scene: &Scene, windows: &[(String, Rect)], id: &str) -> (NodeId, RectNode) {
    let (_, at) = windows.iter().find(|(w, _)| w == id).expect("drawn");
    let mut found = Vec::new();
    groups(scene, scene.root(), &mut found);
    let window = found.iter().find(|(to, _)| *to == at.min());
    let first = scene.children(window.expect("its group").1)[0];
    match &scene.node(first).unwrap().kind {
        NodeKind::Rect(rect) => (first, *rect),
        other => panic!("a window's group starts with a rectangle, not {other:?}"),
    }
}

#[test]
fn a_window_eris_is_at_glows_around_its_frame_and_the_others_do_not() {
    let hosted = hosted(json!([{ "window": "endue.mail", "level": 1 }]));
    let (scene, windows) = drawn(&hosted);
    assert_eq!(windows.len(), 2);
    let theme = ChromeTheme::default();
    let (_, mail) = windows.iter().find(|(w, _)| w == "endue.mail").unwrap();
    let (node, glow) = under(&scene, &windows, "endue.mail");
    // In the window's own units, a rim 3 px out round its frame (ADR 0760): nothing of it lies
    // over the window.
    assert_eq!(
        glow.rect,
        Rect::new(-3.0, -3.0, mail.width + 6.0, mail.height + 6.0)
    );
    assert_eq!(glow.fill, Color::TRANSPARENT.into());
    assert_eq!(glow.stroke.unwrap().width, 1.5);
    assert_eq!(glow.stroke.unwrap().color, theme.window.glow.fade(0.75));
    assert_eq!(glow.shadow.unwrap().color, theme.window.glow.fade(0.32));
    assert!(!scene.node(node).unwrap().hit, "the pointer goes through");
    let (_, frame) = under(&scene, &windows, "endue.notes");
    assert_eq!(
        frame.fill,
        theme.window.fill.into(),
        "Notes starts with its frame"
    );
}

#[test]
fn it_glows_as_brightly_as_the_page_says_and_goes_dark_with_the_next_report() {
    let mut hosted = hosted(json!([{ "window": "endue.notes", "level": 0.6 },
        { "window": "endue.mail", "level": 1 }, { "window": "window-gone", "level": 1 }]));
    let (scene, windows) = drawn(&hosted);
    let brand = ChromeTheme::default().window.glow;
    let rim = |id: &str| under(&scene, &windows, id).1.stroke.unwrap().color;
    // Looked at, Notes glows softer than Mail, which she uses; a window not on the desk is none.
    assert!((rim("endue.notes").a - brand.a * 0.45).abs() < 1e-6);
    assert_eq!(rim("endue.mail"), brand.fade(0.75));
    hosted.apply(report(2, json!([])), Instant::now());
    let (scene, windows) = drawn(&hosted);
    for id in ["endue.notes", "endue.mail"] {
        let (_, first) = under(&scene, &windows, id);
        assert_eq!(
            first.fill,
            ChromeTheme::default().window.fill.into(),
            "{id}"
        );
    }
}

#[test]
fn a_window_an_agent_uses_glows_in_the_agents_colour_and_hers_in_her_gold() {
    let hosted = hosted(json!([{ "window": "endue.notes", "level": 1 },
        { "window": "endue.mail", "level": 1, "by": "agent" }]));
    let (scene, windows) = drawn(&hosted);
    let theme = ChromeTheme::default();
    let rim = |id: &str| under(&scene, &windows, id).1.stroke.unwrap().color;
    // ADR 0775: whose work it is decides the colour, not how brightly it glows.
    assert_eq!(rim("endue.notes"), theme.window.glow.fade(0.75));
    assert_eq!(rim("endue.mail"), theme.window.glow_agent.fade(0.75));
    assert_ne!(theme.window.glow, theme.window.glow_agent);
}

#[test]
fn a_report_names_the_windows_eris_is_at_and_how_brightly_each_glows() {
    let report: DeskReport = serde_json::from_value(json!({
        "seq": 1, "width": 1280, "height": 800,
        "lit": [{ "window": "endue.mail", "level": 0.6 }, { "window": "window-1", "level": 1 },
            { "window": "window-2", "level": 4 }, { "window": "window-3" },
            { "window": "local:codex", "level": 0.6, "by": "agent" }]
    }))
    .unwrap();
    let level = |id: &str| report.glow_of(id).0;
    assert_eq!(level("endue.mail"), 0.6);
    assert_eq!(level("window-1"), 1.0);
    assert_eq!(level("window-2"), 1.0, "never past full");
    assert_eq!(level("window-3"), 0.0, "no level: dark");
    assert_eq!(level("endue.notes"), 0.0, "she is not at it");
    // Hers unless the page says an agent's (ADR 0775).
    assert_eq!(report.glow_of("endue.mail").1, LitBy::Eris);
    assert_eq!(report.glow_of("local:codex"), (0.6, LitBy::Agent));
    // A page that says nothing of it lights nothing.
    let quiet: DeskReport =
        serde_json::from_value(json!({ "seq": 1, "width": 1280, "height": 800 })).unwrap();
    assert_eq!(quiet.glow_of("endue.mail"), (0.0, LitBy::Eris));
}

/// The light on window `id`'s rim, where its centre is in the window's own units: the dot of her
/// gold, fully bright, the frame's group holds.
fn light(scene: &Scene, windows: &[(String, Rect)], id: &str) -> Option<Vec2> {
    let (_, at) = windows.iter().find(|(w, _)| w == id).expect("drawn");
    let mut found = Vec::new();
    groups(scene, scene.root(), &mut found);
    let (_, group) = found.iter().find(|(to, _)| *to == at.min())?;
    let gold = ChromeTheme::default().window.glow.fade(1.0).into();
    scene
        .children(*group)
        .iter()
        .find_map(|c| match &scene.node(*c)?.kind {
            NodeKind::Rect(r) if r.fill == gold => Some((r.rect.min() + r.rect.max()) / 2.0),
            _ => None,
        })
}

#[test]
fn a_light_runs_round_the_rim_of_a_window_she_uses_a_lap_in_eight_seconds() {
    let mut hosted = hosted(json!([]));
    let lit =
        json!([{ "window": "endue.mail", "level": 1 }, { "window": "endue.notes", "level": 0.6 }]);
    hosted.apply(lighted(2, lit, true), Instant::now());
    let theme = ChromeTheme::default();
    let at = |hosted: &mut Hosted, ms: f64| {
        hosted.hold_clock(Some(ms));
        let (scene, windows) = drawn(hosted);
        let (_, mail) = windows
            .iter()
            .find(|(w, _)| w == "endue.mail")
            .cloned()
            .unwrap();
        (
            light(&scene, &windows, "endue.mail"),
            mail,
            light(&scene, &windows, "endue.notes"),
        )
    };
    // Along the middle of the rim, clockwise from the left end of its top edge (ADR 0760).
    let rim = |mail: Rect, t: f32| {
        let whole = Rect::new(0.0, 0.0, mail.width, mail.height);
        rim_point(whole.inflate(2.25), theme.window.radius + 2.25, t)
    };
    let mut was = None;
    for (ms, t) in [(0.0, 0.0), (1000.0, 0.125), (2000.0, 0.25), (6000.0, 0.75)] {
        let (on, mail, notes) = at(&mut hosted, ms);
        let on = on.expect("a light on Mail's rim");
        assert!(
            (on - rim(mail, t)).length() < 0.5,
            "{ms} ms: {on} is {t} of the way round"
        );
        assert_ne!(Some(on), was, "each frame places it further round");
        assert_eq!(
            notes, None,
            "she only looks at Notes: no light runs round it"
        );
        was = Some(on);
    }
    let (start, _, _) = at(&mut hosted, 0.0);
    assert_eq!(at(&mut hosted, 8000.0).0, start, "a lap in 8 s");
}

#[test]
fn no_light_runs_and_no_frame_is_asked_for_it_below_full_or_when_the_page_says_no() {
    let used = json!([{ "window": "endue.mail", "level": 1 }]);
    assert!(lighted(1, used.clone(), true).light_runs());
    // Under reduced motion, below rich or while the screen is shared the page lets none run.
    assert!(!lighted(1, used.clone(), false).light_runs());
    // Below 0.95 she looks at it, or it is the window the person is using: a glow, no light.
    assert!(!lighted(1, json!([{ "window": "endue.mail", "level": 0.94 }]), true).light_runs());
    assert!(!lighted(1, json!([]), true).light_runs());
    // An agent's window keeps its glow in its own colour, with no light of hers (ADR 0775).
    let agent = json!([{ "window": "endue.mail", "level": 1, "by": "agent" }]);
    assert!(!lighted(1, agent.clone(), true).light_runs());
    for (lit, may) in [(used, false), (agent, true)] {
        let mut hosted = hosted(json!([]));
        hosted.apply(lighted(2, lit, may), Instant::now());
        let (scene, windows) = drawn(&hosted);
        assert_eq!(
            light(&scene, &windows, "endue.mail"),
            None,
            "may run: {may}"
        );
    }
}

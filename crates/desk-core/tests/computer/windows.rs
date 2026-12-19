//! computer.windows.act (ADR 0476): another app's window by its id, under computer:control and
//! the scope's apps; a named place from the work area of its display or the one named; raise brings
//! a window to the front; an agent's move passes under the app's allowance and close asks every
//! time; a refusing window says why. computer.windows marks the desk's own windows.

use std::sync::Arc;

use desk_brain_endue::HttpBrain;
use desk_bridge::ErrorCode;
use desk_computer::fake::FakeComputer;
use desk_computer::screen::{Display, WindowScope};
use desk_computer::{Computer, Rect};
use desk_core::{BrainOptions, Core};
use serde_json::{Value, json};

use super::common::Echo;
use super::fake::*;
use super::support::*;

fn act(
    core: &Core,
    caller: &str,
    params: Value,
    scope: Value,
) -> Result<Value, desk_bridge::BridgeError> {
    let mut params = params;
    params["scope"] = scope;
    call(core, caller, "computer.windows.act", params)
}

fn bounds(fake: &FakeComputer, id: u32) -> Option<Rect> {
    let all = fake.windows(WindowScope::All).unwrap();
    all.into_iter().find(|w| w.id == id).map(|w| w.bounds)
}

#[test]
fn each_window_act_needs_control_and_its_app() {
    let (home, fake) = (home("windows-perm"), fake());
    let core = core(&home, &fake);
    let left = json!({ "window": 7, "act": "frame", "place": "left-half" });
    let refused = act(&core, APP, left.clone(), control(None)).unwrap_err();
    assert_eq!(refused.code, ErrorCode::PermissionDenied);
    grant(&core, APP, control(Some(&[SAFARI])));
    let other = json!({ "window": 9, "act": "minimize" });
    let textedit = act(&core, APP, other, control(Some(&[SAFARI]))).unwrap_err();
    assert_eq!(
        textedit.code,
        ErrorCode::PermissionDenied,
        "TextEdit's window"
    );
    let done = act(&core, APP, left, control(Some(&[SAFARI]))).unwrap();
    assert_eq!(
        done["window"]["bounds"],
        json!({ "x": 0.0, "y": 25.0, "width": 720.0, "height": 800.0 })
    );
    let missing = act(
        &core,
        APP,
        json!({ "window": 99, "act": "close" }),
        control(Some(&[SAFARI])),
    );
    assert_eq!(missing.unwrap_err().code, ErrorCode::NotFound);
    let bare = act(
        &core,
        APP,
        json!({ "window": 7, "act": "frame" }),
        control(Some(&[SAFARI])),
    );
    assert_eq!(bare.unwrap_err().code, ErrorCode::InvalidParams);
}

#[test]
fn raise_brings_a_window_to_the_front_from_the_dock_too() {
    let (home, fake) = (home("windows-raise"), fake());
    let core = core(&home, &fake);
    grant(&core, APP, control(None));
    let minimise = json!({ "window": 9, "act": "minimize" });
    act(&core, APP, minimise, control(None)).unwrap();
    let raised = act(
        &core,
        APP,
        json!({ "window": 9, "act": "raise" }),
        control(None),
    )
    .unwrap();
    assert_eq!(raised["window"]["id"], 9);
    assert_eq!(raised["window"]["onScreen"], true);
    assert!(
        raised["summary"].as_str().unwrap_or("").contains("front"),
        "{raised}"
    );
    let front = fake.windows(WindowScope::OnScreen).unwrap();
    assert_eq!(front.first().map(|w| w.id), Some(9), "TextEdit's leads");
    assert!(fake.posted().is_empty(), "no click stands in");
}

#[test]
fn the_desks_own_windows_say_so_and_no_other_does() {
    let mine = i32::try_from(std::process::id()).unwrap();
    let fake = Arc::new(fake_computer().with_windows(vec![
        window(3, mine, "endue", "ai.endue.desktop", 0.0),
        window(7, 412, "Safari", SAFARI, 0.0),
    ]));
    let home = home("windows-desk");
    let core = core(&home, &fake);
    grant(&core, APP, see(None));
    let listed = call(
        &core,
        APP,
        "computer.windows",
        json!({ "scope": see(None) }),
    )
    .unwrap();
    let windows = listed["windows"].as_array().unwrap();
    assert_eq!(windows[0]["desk"], true);
    assert!(windows[1].get("desk").is_none(), "{}", windows[1]);
}

#[test]
fn a_window_act_cannot_target_the_desk_even_with_unrestricted_control() {
    let mine = i32::try_from(std::process::id()).unwrap();
    // The window server knows the owner even if the running app list omits it.
    let mut own = window(3, mine, "endue", "ai.endue.desktop", 0.0);
    own.bundle_id = None;
    let fake = Arc::new(fake_computer().with_windows(vec![own]));
    let home = home("windows-own-act");
    let core = core(&home, &fake);
    grant(&core, APP, control(None));

    for params in [
        json!({ "window": 3, "act": "frame", "place": "left-half" }),
        json!({ "window": 3, "act": "minimize" }),
        json!({ "window": 3, "act": "restore" }),
        json!({ "window": 3, "act": "raise" }),
        json!({ "window": 3, "act": "full-screen" }),
        json!({ "window": 3, "act": "exit-full-screen" }),
        json!({ "window": 3, "act": "close" }),
    ] {
        let refused = act(&core, APP, params, control(None)).unwrap_err();
        assert_eq!(refused.code, ErrorCode::PermissionDenied);
        assert!(refused.message.contains("other apps"), "{refused:?}");
    }
    grant(&core, MIRA, control(None));
    let raise = json!({ "window": 3, "act": "raise" });
    let refused = act(&core, MIRA, raise, control(None)).unwrap_err();
    assert_eq!(refused.code, ErrorCode::PermissionDenied);
    assert_eq!(runs(&core)[0]["state"], "failed");
    assert!(fake.acts().is_empty(), "no window act reached the driver");
}

#[test]
fn a_named_place_is_computed_from_the_windows_display() {
    let display = |id, bounds: Rect, work: Rect, main| Display {
        id,
        bounds,
        work,
        scale: 2.0,
        main,
        builtin: main,
    };
    let fake = Arc::new(
        FakeComputer::new()
            .with_displays(vec![
                display(
                    1,
                    Rect::new(0.0, 0.0, 1440.0, 900.0),
                    Rect::new(0.0, 25.0, 1440.0, 800.0),
                    true,
                ),
                display(
                    2,
                    Rect::new(1440.0, 0.0, 1920.0, 1080.0),
                    Rect::new(1440.0, 25.0, 1920.0, 1055.0),
                    false,
                ),
            ])
            .with_apps(vec![
                app(412, "Safari", SAFARI, true),
                app(530, "TextEdit", TEXTEDIT, false),
            ])
            .with_windows(vec![
                window(7, 412, "Safari", SAFARI, 0.0),
                window(9, 530, "TextEdit", TEXTEDIT, 1500.0),
            ]),
    );
    let home = home("windows-place");
    let core = core(&home, &fake);
    grant(&core, APP, control(None));
    act(
        &core,
        APP,
        json!({ "window": 9, "act": "frame", "place": "right-half" }),
        control(None),
    )
    .unwrap();
    assert_eq!(
        bounds(&fake, 9),
        Some(Rect::new(2400.0, 25.0, 960.0, 1055.0)),
        "TextEdit's own display"
    );
    act(
        &core,
        APP,
        json!({ "window": 7, "act": "frame", "place": "fill", "display": 2 }),
        control(None),
    )
    .unwrap();
    assert_eq!(
        bounds(&fake, 7),
        Some(Rect::new(1440.0, 25.0, 1920.0, 1055.0))
    );
    act(
        &core,
        APP,
        json!({ "window": 7, "act": "frame", "display": 1 }),
        control(None),
    )
    .unwrap();
    assert_eq!(
        bounds(&fake, 7),
        Some(Rect::new(0.0, 25.0, 1440.0, 800.0)),
        "centre, clipped to the area"
    );
    let frame = json!({ "x": 10.0, "y": 40.0, "width": 500.0, "height": 300.0 });
    act(
        &core,
        APP,
        json!({ "window": 7, "act": "frame", "frame": frame }),
        control(None),
    )
    .unwrap();
    assert_eq!(bounds(&fake, 7), Some(Rect::new(10.0, 40.0, 500.0, 300.0)));
    let none = act(
        &core,
        APP,
        json!({ "window": 7, "act": "frame", "place": "fill", "display": 5 }),
        control(None),
    );
    assert_eq!(none.unwrap_err().code, ErrorCode::NotFound);
}

#[test]
fn a_refusing_window_answers_why() {
    let fake = Arc::new(
        FakeComputer::new()
            .with_apps(vec![app(412, "Safari", SAFARI, true)])
            .with_windows(vec![window(7, 412, "Safari", SAFARI, 0.0)])
            .with_fixed(vec![7]),
    );
    let home = home("windows-fixed");
    let core = core(&home, &fake);
    grant(&core, APP, control(None));
    let fixed = act(
        &core,
        APP,
        json!({ "window": 7, "act": "frame", "place": "left-half" }),
        control(None),
    );
    let fixed = fixed.unwrap_err();
    assert_eq!(fixed.code, ErrorCode::Unsupported);
    assert!(
        fixed.message.contains("keeps its own size"),
        "{}",
        fixed.message
    );
    assert_eq!(bounds(&fake, 7), Some(Rect::new(0.0, 0.0, 700.0, 800.0)));
    assert!(fake.posted().is_empty(), "no key or click stands in");
}

fn tool(params: Value) -> String {
    let mut params = params;
    params["scope"] = control(None);
    format!("tool computer.windows.act as mira: {params}")
}

#[test]
fn moving_needs_no_card_under_an_allowance_and_close_asks_every_time() {
    let echo = Echo::start();
    let (home, fake) = (home("windows-tiers"), fake());
    let brain = Arc::new(HttpBrain::new(echo.url()).unwrap());
    let core = Arc::new(core(&home, &fake).with_brain(brain, BrainOptions::default()));
    core.route_tools();
    grant(&core, "desk", json!({ "permission": "brain:converse" }));
    grant(&core, MIRA, control(None));
    let deliveries = core.events().subscribe_addressed();
    let lines = [
        tool(json!({ "window": 7, "act": "frame", "place": "left-half" })),
        tool(json!({ "window": 7, "act": "minimize" })),
        tool(json!({ "window": 7, "act": "restore" })),
        tool(json!({ "window": 7, "act": "close" })),
    ];
    let say = json!({ "text": lines.join("\n"), "scope": { "permission": "brain:converse" } });
    call(&core, "desk", "brain.say", say).unwrap();
    let first = wait_for(&deliveries, "perm.approval");
    assert_eq!(first.data()["action"], "computer.windows.act");
    assert_eq!(first.data()["untilStopApp"], "Safari");
    approve_as_desk(&core, &first, "app");
    let close = wait_for(&deliveries, "perm.approval");
    assert_eq!(close.data()["action"], "computer.windows.act");
    assert!(
        close.data().get("untilStopApp").is_none(),
        "{}",
        close.data()
    );
    assert!(close.data().get("task").is_none(), "{}", close.data());
    assert!(
        fake.windows(WindowScope::OnScreen)
            .unwrap()
            .iter()
            .any(|w| w.id == 7),
        "restored before close"
    );
    approve_as_desk(&core, &close, "once");
    loop {
        let seen = wait_for(&deliveries, "brain.turn");
        if seen.data()["kind"] == "completed" {
            break;
        }
    }
    assert_eq!(bounds(&fake, 7), None, "closed");
}

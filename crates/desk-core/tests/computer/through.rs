//! What stands over an app and lets every press through is never what an act is for (ADR 0897): the
//! desk's own ring round what Eris pressed a moment ago, another app's overlay. The window behind it
//! is, with its name on the card, its place in the one window agents are kept to, and what the agent
//! saw there. The desk's own window, which does take presses, stays the person's.

use std::path::Path;
use std::sync::Arc;

use desk_bridge::ErrorCode;
use desk_computer::Rect;
use desk_computer::ax::Element;
use desk_computer::fake::FakeComputer;
use desk_computer::screen::Window;
use desk_core::Core;
use serde_json::json;

use super::fake::*;
use super::support::*;

const RING: u32 = 90;

/// Over the whole display, above every app.
fn overlay(id: u32, pid: i32, name: &str) -> Window {
    Window {
        title: None,
        bounds: Rect::new(0.0, 0.0, 1440.0, 900.0),
        layer: 25,
        ..window(id, pid, name, "com.example.overlay", 0.0)
    }
}

/// The desk's own ring, of this process as the desk's is of the desk.
fn ring() -> Window {
    overlay(RING, i32::try_from(std::process::id()).unwrap(), "endue")
}

fn apps() -> Vec<Window> {
    vec![
        window(7, 412, "Safari", SAFARI, 0.0),
        window(9, 530, "TextEdit", TEXTEDIT, 720.0),
    ]
}

fn over(fake: &FakeComputer, first: Window) {
    fake.set_windows([vec![first], apps()].concat());
}

fn looking(tag: &str, fake: &Arc<FakeComputer>) -> Core {
    let core = core(&home(tag), fake);
    grant(&core, MIRA, control(None));
    grant(&core, MIRA, see(None));
    core
}

fn look(core: &Core) {
    let whole = json!({ "scope": see(None) });
    call(core, MIRA, "computer.screenshot", whole).unwrap();
}

#[test]
fn a_press_goes_through_the_ring_round_the_one_before() {
    let fake = fake();
    let send = Element::new("AXButton").title("보내기");
    fake.put_under(Rect::new(90.0, 90.0, 40.0, 20.0), send);
    let core = looking("through-ring", &fake);
    let deliveries = core.events().subscribe_addressed();
    look(&core);
    // Her first press put the ring up.
    over(&fake, ring());
    fake.lets_through(vec![RING]);
    for _ in 0..2 {
        let pressing = || click(&core, MIRA, 100.0, control(None));
        let (approval, done) = held(&core, &deliveries, "once", pressing);
        assert_eq!(done.unwrap()["app"]["bundleId"], SAFARI);
        let card = approval.data();
        let (app, act) = (&card["target"], &card["preview"]["text"]);
        assert!(app.as_str().unwrap().contains(SAFARI), "{card}");
        assert!(act.as_str().unwrap().contains("보내기"), "{card}");
        assert_eq!(card["risk"], "send", "it still says what it may cost");
    }
    assert_eq!(fake.posted().len(), 6, "both were sent");
}

#[test]
fn the_desks_own_window_is_the_persons() {
    let fake = fake();
    let core = looking("through-desk", &fake);
    look(&core);
    over(&fake, ring());
    let refused = click(&core, MIRA, 100.0, control(None)).unwrap_err();
    assert_eq!(refused.code, ErrorCode::PermissionDenied);
    assert!(
        refused.message.contains("the desk itself"),
        "{}",
        refused.message
    );
    assert!(fake.posted().is_empty());
}

#[test]
fn an_overlay_that_came_up_since_the_look_changes_nothing() {
    let fake = fake();
    let core = looking("through-overlay", &fake);
    let deliveries = core.events().subscribe_addressed();
    look(&core);
    over(&fake, overlay(91, 600, "Dimmer"));
    let refused = click(&core, MIRA, 100.0, control(None)).unwrap_err();
    assert!(
        refused.message.contains("another window of Dimmer"),
        "one that takes the press: {}",
        refused.message
    );
    fake.lets_through(vec![91]);
    let pressing = || click(&core, MIRA, 100.0, control(None));
    held(&core, &deliveries, "once", pressing).1.unwrap();
    // The window she says she means is the one behind it too.
    let meant = || {
        let params = json!({ "x": 100.0, "y": 100.0, "seen": { "window": 7 },
            "scope": control(None) });
        call(&core, MIRA, "computer.input.click", params)
    };
    held(&core, &deliveries, "once", meant).1.unwrap();
}

#[test]
fn the_one_window_agents_are_kept_to_is_pressed_through_the_ring() {
    const PAGE: &str = "endue.computer";
    let fake = fake();
    let core = looking("through-only", &fake);
    let app = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../apps/computer");
    assert!(core.install_app(&app, true).built_in);
    grant(&core, "desk", app_manage());
    set_enabled(&core, PAGE, true);
    grant(&core, PAGE, control(None));
    let only = json!({ "window": 7, "scope": control(None) });
    call(&core, PAGE, "computer.only", only).unwrap();
    over(&fake, ring());
    fake.lets_through(vec![RING]);
    let deliveries = core.events().subscribe_addressed();
    let pressing = || click(&core, MIRA, 100.0, control(None));
    held(&core, &deliveries, "once", pressing).1.unwrap();
    let other = click(&core, MIRA, 800.0, control(None)).unwrap_err();
    assert_eq!(other.code, ErrorCode::PermissionDenied);
    assert!(other.message.contains("one window"), "{}", other.message);
}

//! What must not reach the window does not, on a real screen.

use std::time::Duration;

use desk_bridge::ErrorCode;
use serde_json::{Value, json};

use super::desk::{Check, Desk, act, released, shows};
use super::seen::{PAD, STILL, Seen, What};
use super::window::Window;

pub const CHECKS: &[Check] = &[
    ("the_same_press_in_vain_is_not_sent_a_third_time", vain),
    ("a_window_that_came_between_is_not_pressed", between),
    ("only_the_chosen_window_is_seen_and_pressed", only),
    ("a_stop_ends_typing_at_once_until_the_person_resumes", stop),
    ("the_check_says_what_this_computer_can_do", check),
];

fn vain(desk: &Desk) {
    desk.look(json!({ "maxWidth": 1280 })).unwrap();
    for _ in 0..2 {
        assert_eq!(desk.click(STILL.at(30, 30)).unwrap()["outcome"], "same");
        desk.window.heard(released);
    }
    let refused = desk.click(STILL.at(30, 30)).unwrap_err();
    assert_eq!(refused.code, ErrorCode::Cancelled, "{}", refused.message);
    assert!(desk.window.quiet().is_empty(), "it was not pressed again");
    // After a look she may try something else.
    desk.look(json!({ "maxWidth": 1280 })).unwrap();
    assert!(shows(&desk.click(PAD.middle()).unwrap()));
    desk.window.heard(released);
}

fn between(desk: &Desk) {
    desk.look(json!({ "maxWidth": 1280 })).unwrap();
    // Over the pad, a little to the right.
    let other = Window::open_at((160, 100));
    let at = desk.window.on_screen(PAD.middle());
    let pad = json!({ "x": at.x, "y": at.y });
    let refused = desk.act("computer.input.click", pad).unwrap_err();
    assert_eq!(refused.code, ErrorCode::NotFound, "{}", refused.message);
    assert!(
        refused.message.contains("look again"),
        "{}",
        refused.message
    );
    assert!(other.quiet().is_empty(), "the one in front heard nothing");
    assert!(desk.window.quiet().is_empty());
    drop(other);
    desk.look(json!({ "maxWidth": 1280 })).unwrap();
    desk.click(PAD.middle()).unwrap();
    assert_eq!(desk.window.heard(released).len(), 2, "and now it is");
}

fn only(desk: &Desk) {
    let other = Window::open_at((900, 90));
    let chosen = desk
        .page("computer.only", json!({ "window": desk.window.id }))
        .unwrap();
    assert_eq!(chosen["window"]["id"], desk.window.id);
    let all = desk.look(json!({ "maxWidth": 1280 })).unwrap_err();
    assert_eq!(all.code, ErrorCode::PermissionDenied, "{}", all.message);
    let shot = desk
        .look(json!({ "target": { "window": desk.window.id } }))
        .unwrap();
    let origin = desk.window.origin;
    let bounds = &shot["bounds"];
    let side = |key: &str| bounds[key].as_f64().unwrap();
    assert!(
        side("x") <= origin.x && side("x") + side("width") < other.origin.x,
        "the other window is not in the picture: {bounds}"
    );
    let at = other.on_screen(PAD.middle());
    let there = json!({ "x": at.x, "y": at.y });
    let refused = desk.act("computer.input.click", there).unwrap_err();
    assert_eq!(refused.code, ErrorCode::PermissionDenied);
    assert!(other.quiet().is_empty(), "{}", refused.message);
    desk.click(PAD.middle()).unwrap();
    assert_eq!(desk.window.heard(released).len(), 2);
    desk.page("computer.only", json!({})).unwrap();
}

fn stop(desk: &Desk) {
    desk.takes_keys();
    desk.look(json!({ "maxWidth": 1280 })).unwrap();
    let text = "가나다라마바사 ".repeat(60);
    let refused = std::thread::scope(|scope| {
        let core = &desk.core;
        let typing = scope.spawn(|| act(core, "computer.input.type", json!({ "text": text })));
        desk.window.begins(|heard| heard.len() >= 5);
        desk.page("computer.stop", json!({})).unwrap();
        typing.join().unwrap().unwrap_err()
    });
    assert_eq!(refused.code, ErrorCode::Cancelled, "{}", refused.message);
    let typed = |heard: &[Seen]| heard.iter().filter(|s| s.what == What::Key).count();
    std::thread::sleep(Duration::from_millis(300));
    let late = typed(&desk.window.quiet());
    assert!(late < 60, "{late} more after the stop");
    let at = desk.window.on_screen(PAD.middle());
    let pad = json!({ "x": at.x, "y": at.y });
    let still = desk.act("computer.input.click", pad).unwrap_err();
    assert_eq!(still.code, ErrorCode::Cancelled, "{}", still.message);
    assert!(desk.window.quiet().is_empty());
    desk.page("computer.stop", json!({ "resume": true }))
        .unwrap();
    desk.look(json!({ "maxWidth": 1280 })).unwrap();
    desk.click(PAD.middle()).unwrap();
    assert_eq!(desk.window.heard(released).len(), 2);
}

fn check(desk: &Desk) {
    let found = desk.page("computer.check", json!({})).unwrap();
    let of = |name: &str| -> Value {
        let checks = found["checks"].as_array().unwrap();
        checks
            .iter()
            .find(|c| c["check"] == name)
            .cloned()
            .unwrap_or_else(|| panic!("{name} is not checked: {found}"))
    };
    for name in ["displays", "pictures", "windows", "pointer"] {
        assert_eq!(of(name)["ok"], true, "{name}: {found}");
    }
    let times = found["times"].as_array().unwrap();
    let clicks = times.iter().find(|t| t["method"] == "computer.input.click");
    assert!(clicks.is_some(), "the clicks so far are timed: {found}");
}

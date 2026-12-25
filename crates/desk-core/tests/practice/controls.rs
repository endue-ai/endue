//! The system's own button and words in the practice window, as Eris finds and presses them. Only
//! macOS has them: an X11 window of plain areas tells accessibility nothing.

use desk_bridge::ErrorCode;
use serde_json::{Value, json};

use super::desk::{Check, Desk};
use super::seen::{BUTTON, BUTTON_TITLE, WORDS, WORDS_TEXT, What};

pub const CHECKS: &[Check] = &[
    ("a_button_is_found_by_its_name_and_pressed", found),
    ("a_button_that_is_another_now_is_not_pressed", another),
    ("words_are_read_where_they_stand", words),
];

/// The button, as a look told of it, to act on.
fn button(desk: &Desk) -> Value {
    let pid = desk.window.pid;
    let named = json!({ "root": { "pid": pid, "path": [] }, "title": BUTTON_TITLE });
    let found = desk.see("computer.ax.find", named).unwrap();
    let elements = found["elements"].as_array().unwrap();
    assert_eq!(elements.len(), 1, "{found}");
    let one = &elements[0];
    json!({ "pid": pid, "path": one["path"], "role": one["role"], "title": one["title"],
        "frame": one["frame"] })
}

fn press(desk: &Desk, element: Value) -> Result<Value, desk_bridge::BridgeError> {
    let press = json!({ "element": element, "action": "press" });
    desk.act("computer.ax.perform", press)
}

fn found(desk: &Desk) {
    let done = press(desk, button(desk)).unwrap();
    let heard = desk
        .window
        .heard(|heard| heard.iter().any(|s| s.what == What::Pressed));
    assert_eq!(heard.len(), 1, "once, without the pointer: {heard:?}");
    let summary = done["summary"].as_str().unwrap();
    assert!(summary.contains(BUTTON_TITLE), "it says which: {summary}");
}

fn another(desk: &Desk) {
    let mut element = button(desk);
    element["title"] = json!("Delete everything");
    let refused = press(desk, element).unwrap_err();
    assert_eq!(refused.code, ErrorCode::NotFound, "{}", refused.message);
    assert!(desk.window.quiet().is_empty());
}

fn words(desk: &Desk) {
    let target = json!({ "target": { "window": desk.window.id } });
    let read = desk.see("computer.screen.text", target).unwrap();
    let lines = read["lines"].as_array().unwrap();
    let line = |text: &str| {
        let holds = |line: &&Value| line["text"].as_str().is_some_and(|t| t.contains(text));
        lines.iter().find(holds).cloned()
    };
    let words = line(WORDS_TEXT).unwrap_or_else(|| panic!("{WORDS_TEXT} is not read: {read}"));
    let beside = desk.window.on_screen((WORDS.x, WORDS.y));
    let left = words["frame"]["x"].as_f64().unwrap();
    assert!((left - beside.x).abs() <= 12.0, "{words}");
    let name = line("Practice button").expect("the button's name is read too");
    let top = name["frame"]["y"].as_f64().unwrap();
    let above = desk.window.on_screen((BUTTON.x, BUTTON.y));
    assert!((0.0..=f64::from(BUTTON.height)).contains(&(top - above.y)));
}

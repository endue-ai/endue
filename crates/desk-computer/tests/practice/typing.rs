//! The keyboard: text arrives as it was written, in any script, and a chord with its keys held.

use std::time::Duration;

use desk_computer::apps::AppOp;
use desk_computer::keys::Chord;
use desk_computer::{Action, Control, ErrorCode, RateLimit, Verdict};

use super::driver::{Check, Practice};
use super::seen::{Seen, What};
use super::window::Window;

pub const CHECKS: &[Check] = &[
    ("text_arrives_as_it_was_written", text),
    ("a_line_and_a_tab_are_the_keys_a_person_presses", lines),
    ("a_chord_arrives_with_its_keys_held", chords),
    ("a_key_with_a_name_arrives_by_it", named),
    ("a_stop_half_way_types_no_more", stopped),
    (
        "an_app_behind_gets_the_keys_once_it_is_brought_forward",
        brought,
    ),
];

/// The text the window got, its named keys in brackets.
pub fn written(heard: &[Seen]) -> String {
    let keys = heard.iter().filter(|s| s.what == What::Key);
    keys.map(|s| match s.typed() {
        Some(text) => text.to_owned(),
        None => format!("[{}]", s.text),
    })
    .collect()
}

pub fn reads(text: &str) -> impl Fn(&[Seen]) -> bool {
    let length = text.chars().count();
    move |heard| written(heard).chars().count() >= length
}

fn text(p: &Practice) {
    let every = [
        "Hello, World! (it's 100% <fine> ~ {ok} | \"yes\")",
        "안녕하세요, 오늘은 맑음",
        "café naïve Straße",
        "日本語 中文",
        "a😀b",
        " ",
    ];
    for text in every {
        let heard = p.hears(Action::Text(text.to_owned()), reads(text));
        assert_eq!(written(&heard), text, "{heard:?}");
    }
}

fn lines(p: &Practice) {
    let heard = p.hears(Action::Text("한 줄\n둘\tb".to_owned()), |heard| {
        heard.iter().filter(|s| s.text == "b").count() == 1
    });
    assert_eq!(written(&heard), "한 줄[return]둘[tab]b", "{heard:?}");
}

fn chords(p: &Practice) {
    for (chord, key, held) in [
        ("ctrl+a", "a", vec!["ctrl"]),
        ("cmd+c", "c", vec!["cmd"]),
        ("cmd+shift+z", "z", vec!["cmd", "shift"]),
        ("ctrl+option+t", "t", vec!["ctrl", "option"]),
        ("a", "a", vec![]),
    ] {
        let chord = Chord::parse(chord).unwrap();
        let heard = p.hears(Action::Key(chord), |heard| !heard.is_empty());
        assert_eq!(heard.len(), 1, "one key and no more: {heard:?}");
        assert_eq!(heard[0].text.to_lowercase(), key, "{heard:?}");
        assert_eq!(heard[0].held, held, "{heard:?}");
    }
}

fn named(p: &Practice) {
    let every = [
        "return", "tab", "escape", "delete", "left", "right", "up", "down", "f5",
    ];
    for name in every {
        let chord = Chord::parse(name).unwrap();
        let heard = p.hears(Action::Key(chord), |heard| !heard.is_empty());
        assert_eq!(written(&heard), format!("[{name}]"), "{heard:?}");
        assert!(heard[0].held.is_empty(), "{heard:?}");
    }
}

fn stopped(p: &Practice) {
    let slow = Control::new(desk_computer::os(), |_: &Action| Verdict::Allow)
        .with_rate(RateLimit::new(20, 1));
    let stop = slow.stop_flag();
    let text = "0123456789 가나다라마바사 ".repeat(40);
    p.stays_home(&Action::Text(text.clone()));
    let error = std::thread::scope(|scope| {
        let typing = scope.spawn(|| slow.text(text.clone()));
        std::thread::sleep(Duration::from_millis(500));
        stop.raise();
        typing.join().unwrap().unwrap_err()
    });
    assert_eq!(error.code, ErrorCode::Cancelled, "{}", error.message);
    let got = written(&p.window.quiet());
    assert!(!got.is_empty(), "it had begun");
    assert!(got.chars().count() < text.chars().count(), "it went on");
    assert!(text.starts_with(&got), "a part of it, in order: {got:?}");
    let plain = p.hears(Action::Text("b".to_owned()), reads("b"));
    assert_eq!(written(&plain), "b", "no key is left held: {plain:?}");
}

/// The checks are behind their windows, as the desk is once Eris works in an app: from there an ask
/// alone may bring nothing (ADR 0899).
fn brought(p: &Practice) {
    let other = Window::open_at((900, 90));
    let front = || p.control.computer().front_app().unwrap().map(|app| app.pid);
    assert_eq!(front(), Some(other.pid), "the window that opened last");
    let (pid, op) = (p.window.pid, AppOp::Activate);
    p.act(Action::App { pid, op });
    assert_eq!(front(), Some(pid), "it is there once the ask is answered");
    let heard = p.hears(Action::Text("b".to_owned()), reads("b"));
    assert_eq!(written(&heard), "b", "{heard:?}");
    assert!(other.quiet().is_empty(), "the other gets none of it");
}

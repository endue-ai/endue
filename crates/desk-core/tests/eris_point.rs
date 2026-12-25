//! What the person points at (ADR 0617): a line that says "this" or "there" while the hand pointer
//! or a spoken line's start points at a window tells the brain what was under the pointer (the app,
//! its window by id and frame, the control there) ahead of the app in front, and where the pointer
//! ended when it moved; a typed line with no recent pointing, or one with no pointing word, gives
//! none; over the desk's own window it names the desk window by its id.

mod common;
mod point_desk;
mod support;

use std::path::Path;
use std::sync::Arc;

use desk_computer::fake::FakeComputer;
use desk_computer::screen::WindowScope;
use desk_computer::{Computer, Rect};
use point_desk::*;
use serde_json::{Value, json};
use support::*;

#[test]
fn a_hand_pointing_at_another_app_wins_over_the_front() {
    let desk = desk("point-hand", Arc::new(two_apps()));
    desk.point(300.0, 400.0);
    desk.point(990.0, 360.0);

    let words = desk.say("이거 닫아");
    assert!(
        words.starts_with("[The desk as the person sees it"),
        "{words}"
    );
    assert!(words.contains("what was under the pointer"), "{words}");
    let under = words.find(UNDER).expect("what was pointed at is named");
    let front = words
        .find("[In front: Safari")
        .expect("the app in front still is");
    assert!(under < front, "what was pointed at comes first: {words}");
    let pointed = &words[under..front];
    assert!(pointed.contains("990,360 on the screen"), "{pointed}");
    assert!(pointed.contains("Finder (com.apple.finder)"), "{pointed}");
    assert!(pointed.contains("Window: \"Downloads\" (window 42, frame 700,100 600×500)"));
    assert!(pointed.contains("Control: AXButton \"Close\""), "{pointed}");
    assert!(!words.contains(THERE), "the pointer did not move: {words}");
}

#[test]
fn this_there_names_where_the_pointer_ended() {
    let desk = desk("point-there", Arc::new(two_apps()));
    desk.point(990.0, 360.0);
    desk.speak();
    desk.point(300.0, 600.0);

    let words = desk.say("이거 저기로 옮겨");
    let under = words.find(UNDER).expect("what \"this\" was");
    let there = words.find(THERE).expect("where \"there\" is");
    assert!(under < there, "{words}");
    let this = &words[under..there];
    assert!(this.contains("Finder (com.apple.finder)"), "{this}");
    assert!(this.contains("window 42"), "{this}");
    let end = &words[there..];
    let end = &end[..end.find("[In front").unwrap_or(end.len())];
    assert!(end.contains("300,600 on the screen"), "{end}");
    assert!(end.contains("Safari (com.apple.Safari)"), "{end}");
    assert!(end.contains("window 7"), "{end}");
}

#[test]
fn a_typed_line_without_pointing_keeps_the_front() {
    let quiet = desk("point-none", Arc::new(two_apps()));
    let words = quiet.say("이거 닫아");
    assert!(
        !words.contains(UNDER),
        "no pointing, no pointed part: {words}"
    );
    assert!(words.contains("[In front: Safari"), "{words}");

    let pointing = desk("point-no-word", Arc::new(two_apps()));
    pointing.point(990.0, 360.0);
    let words = pointing.say("다운로드 폴더 열어 줘");
    assert!(
        !words.contains(UNDER),
        "no pointing word, no pointed part: {words}"
    );
    let words = pointing.say("close that");
    assert!(
        words.contains(UNDER),
        "an English pointing word counts: {words}"
    );
}

#[test]
fn pointing_at_a_desk_window_names_it() {
    let own = std::process::id() as i32;
    let fake = FakeComputer::new()
        .with_apps(vec![
            app(own, "endue", "ai.endue.desk", true),
            app(SAFARI, "Safari", "com.apple.Safari", false),
        ])
        .with_windows(vec![
            window(
                3,
                own,
                "endue",
                "endue",
                Rect::new(0.0, 25.0, 1440.0, 875.0),
            ),
            window(
                7,
                SAFARI,
                "Safari",
                "Release notes",
                Rect::new(0.0, 25.0, 600.0, 800.0),
            ),
        ]);
    let desk = desk("point-desk", Arc::new(fake));
    desk.point(300.0, 225.0);

    let words = desk.say("이거 닫아");
    let under = words.find(UNDER).expect("the desk window pointed at");
    let line = &words[under..];
    let line = &line[..line.find('\n').unwrap()];
    assert!(line.contains("the desk's window w1 (\"Notes\")"), "{line}");
    assert!(line.contains("300,200 on the desk"), "{line}");
    assert!(
        !line.contains("Safari"),
        "the desk's window covers Safari there: {line}"
    );
}

#[test]
fn kept_to_one_window_a_line_tells_of_no_other() {
    let fake = Arc::new(two_apps());
    let desk = desk("point-only", fake.clone());
    let app = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../apps/computer");
    assert!(desk.core.install_app(&app, true).built_in);
    grant(&desk.core, "desk", app_manage());
    set_enabled(&desk.core, "endue.computer", true);
    let control = json!({ "permission": "computer:control" });
    grant(&desk.core, "endue.computer", control.clone());
    let only = |window: Value| {
        let params = json!({ "window": window, "scope": control });
        call(&desk.core, "endue.computer", "computer.only", params).unwrap()
    };
    desk.point(990.0, 360.0);

    // Finder's window alone: Safari in front is nobody's business, what is pointed at is told.
    only(json!(42));
    let words = desk.say("이거 닫아");
    assert!(
        words.contains("Window: \"Downloads\" (window 42"),
        "{words}"
    );
    for hidden in ["Safari", "Release notes", "example.com"] {
        assert!(!words.contains(hidden), "{hidden} in {words}");
    }
    // Safari's alone: the Finder under the pointer is not told of.
    only(json!(7));
    let words = desk.say("이거 닫아");
    assert!(words.contains("[In front: Safari"), "{words}");
    assert!(words.contains("keeps out of what Eris sees"), "{words}");
    assert!(
        !words.contains("Downloads") && !words.contains("Close"),
        "{words}"
    );
    // Once it is closed nothing is told until the person chooses again.
    let safari = fake.windows(WindowScope::All).unwrap();
    let rest = safari.into_iter().filter(|w| w.id != 7).collect();
    fake.set_windows(rest);
    let words = desk.say("이거 닫아");
    assert!(
        !words.contains("In front") && !words.contains("Downloads"),
        "{words}"
    );
    call(
        &desk.core,
        "endue.computer",
        "computer.only",
        json!({ "scope": control }),
    )
    .unwrap();
    assert!(desk.say("이거 닫아").contains("Downloads"));
}

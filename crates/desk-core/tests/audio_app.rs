//! Acceptance tests of #1735 (ADR 0850): one app's sound for live subtitles, over desk-sys's fake
//! app sound and scripted recogniser and desk-computer's fake screen, so nothing taps a real app.
//! Only the runtime hears another app; such a capture sends its words and no frame, says it hears
//! an app, and names the app (the one asked for, or the meeting on screen). Heard line by line, the
//! recogniser starts again after a pause, or once a line ran too long, and each line's words carry
//! its number, its final words once. A desk without app sound answers `unsupported`.

#[allow(dead_code)]
#[path = "computer/fake.rs"]
mod fake;
mod support;

use std::sync::Arc;

use desk_bridge::{BridgeError, ErrorCode};
use desk_computer::Rect;
use desk_computer::fake::FakeComputer;
use desk_core::Core;
use desk_sys::audio::app::FakeAppSound;
use desk_sys::speech::fake::FakeRecogniser;
use fake::{app, window};
use serde_json::{Value, json};
use support::{Seen, call, drain, grant, home, install_hello_declaring, roots};

const ZOOM: &str = "us.zoom.xos";
const SAFARI: &str = "com.apple.Safari";
const ZOOM_PID: i32 = 600;
/// One 20 ms frame at 16 kHz, mono.
const FRAME: usize = 320;
/// `PAUSE_MS` and `LONGEST_MS` of the core's lines, in frames.
const PAUSE: usize = 700 / 20;
const LONGEST: usize = 8000 / 20;

fn scope() -> Value {
    json!({ "permission": "audio:capture" })
}

/// Safari in front, zoom.us behind it; with `meeting`, zoom's window says a meeting is on.
fn screen(meeting: bool) -> Arc<FakeComputer> {
    let mut zoom = window(8, ZOOM_PID, "zoom.us", ZOOM, 720.0);
    if meeting {
        zoom.title = Some("Zoom Meeting".to_owned());
    }
    Arc::new(
        FakeComputer::new()
            .with_apps(vec![
                app(412, "Safari", SAFARI, true),
                app(ZOOM_PID, "zoom.us", ZOOM, false),
            ])
            .with_windows(vec![window(7, 412, "Safari", SAFARI, 0.0), zoom]),
    )
}

struct Desk {
    core: Core,
    sound: Arc<FakeAppSound>,
    words: Arc<FakeRecogniser>,
}

fn desk(tag: &str, script: &[(usize, &str)], meeting: bool, with_sound: bool) -> Desk {
    let home = home(tag);
    let sound = Arc::new(FakeAppSound::new());
    let words = Arc::new(FakeRecogniser::new().with_script(script));
    let mut core = Core::new(roots(&home))
        .with_speech(words.clone())
        .with_computer(screen(meeting));
    if with_sound {
        core = core.with_app_sound(sound.clone());
    }
    install_hello_declaring(&core, &home, json!([scope()]));
    grant(&core, "desk", scope());
    grant(&core, "example.hello", scope());
    Desk { core, sound, words }
}

fn start(desk: &Desk, caller: &str, app: Value, lines: bool) -> Result<Value, BridgeError> {
    let params = json!({
        "scope": scope(),
        "app": app,
        "transcribe": { "lang": "en", "lines": lines },
    });
    call(&desk.core, caller, "audio.capture.start", params)
}

fn play(desk: &Desk, frames: usize) {
    desk.sound.push(ZOOM_PID, &vec![0.25; FRAME * frames]);
}

fn stop(desk: &Desk, capture: &str) {
    let params = json!({ "captureId": capture, "scope": scope() });
    call(&desk.core, "desk", "audio.capture.stop", params).unwrap();
}

/// Each `audio.heard` as (line, words, final), in the order it came.
fn heard(seen: &[Seen]) -> Vec<(Option<u64>, String, bool)> {
    seen.iter()
        .filter(|s| s.name() == "audio.heard")
        .map(|s| {
            let data = s.data();
            (
                data["line"].as_u64(),
                data["text"].as_str().unwrap_or_default().to_owned(),
                data["final"].as_bool().unwrap_or_default(),
            )
        })
        .collect()
}

/// What the capture says of where zoom's windows lie over the desk's.
fn over(tag: &str, zoom: &[Rect], own: &[(Rect, i32)]) -> Value {
    let me = i32::try_from(std::process::id()).unwrap();
    let at = |id: usize, pid: i32, name: &str, bundle: &str, bounds: Rect| {
        let mut w = window(u32::try_from(id).unwrap(), pid, name, bundle, 0.0);
        w.bounds = bounds;
        w
    };
    let mut windows: Vec<_> = (zoom.iter().enumerate())
        .map(|(i, r)| at(i + 1, ZOOM_PID, "zoom.us", ZOOM, *r))
        .collect();
    for (i, (r, layer)) in own.iter().enumerate() {
        let mut w = at(i + 20, me, "endue", "ai.endue.desk", *r);
        w.layer = *layer;
        windows.push(w);
    }
    let computer = FakeComputer::new()
        .with_apps(vec![app(ZOOM_PID, "zoom.us", ZOOM, true)])
        .with_windows(windows);
    let core = Core::new(roots(&home(tag)))
        .with_speech(Arc::new(FakeRecogniser::new()))
        .with_computer(Arc::new(computer))
        .with_app_sound(Arc::new(FakeAppSound::new()));
    grant(&core, "desk", scope());
    let params = json!({ "scope": scope(), "app": { "pid": ZOOM_PID } });
    let started = call(&core, "desk", "audio.capture.start", params).unwrap();
    started["app"]["over"].clone()
}

#[test]
fn a_heard_app_says_where_it_lies_over_the_desk() {
    let desk = (Rect::new(0.0, 25.0, 1440.0, 875.0), 0);
    // The island is the desk's too, higher up: it is not the desk's window.
    let island = (Rect::new(0.0, 0.0, 2000.0, 2000.0), 25);
    let call = Rect::new(40.0, 225.0, 620.0, 410.0);
    let small = Rect::new(900.0, 600.0, 200.0, 120.0);
    assert_eq!(
        over("over-both", &[small, call], &[island, desk]),
        json!({ "x": 40.0, "y": 200.0, "width": 620.0, "height": 410.0 })
    );
    let beside = Rect::new(1440.0, 25.0, 800.0, 600.0);
    let none = Value::Null;
    assert_eq!(over("over-beside", &[beside], &[desk]), none);
    assert_eq!(over("over-no-desk", &[call], &[island]), none);
    assert_eq!(over("over-no-window", &[], &[desk]), none);
}

#[test]
fn an_apps_sound_is_the_runtimes_alone() {
    let desk = desk("audio-app-alone", &[(2, "hello")], false, true);
    let pid = json!({ "pid": ZOOM_PID });
    let refused = start(&desk, "example.hello", pid, false).unwrap_err();
    assert_eq!(refused.code, ErrorCode::Forbidden);
    assert!(desk.sound.opened().is_empty(), "nothing was tapped");
    assert_eq!(desk.core.capture_count(), 0);
}

#[test]
fn an_apps_sound_sends_its_words_and_no_frames() {
    let desk = desk(
        "audio-app-words",
        &[(2, "hello"), (4, "hello there")],
        false,
        true,
    );
    let deliveries = desk.core.events().subscribe_addressed();
    let started = start(&desk, "desk", json!({ "pid": ZOOM_PID }), false).unwrap();
    assert_eq!(
        started["app"],
        json!({ "pid": ZOOM_PID, "name": "zoom.us" })
    );
    let tapped = desk.sound.opened();
    assert_eq!(tapped.len(), 1);
    assert_eq!(tapped[0].pid, ZOOM_PID);
    assert_eq!(
        tapped[0].bundle_id.as_deref(),
        Some(ZOOM),
        "its helpers come along"
    );
    let capture = started["captureId"].as_str().unwrap().to_owned();
    play(&desk, 6);
    stop(&desk, &capture);

    let seen = drain(&deliveries);
    assert!(
        !seen.iter().any(|s| s.name() == "audio.frame"),
        "an app's sound reaches nobody as audio"
    );
    for s in seen.iter().filter(|s| s.name() == "audio.heard") {
        assert_eq!(
            s.to,
            Some(vec!["desk".to_owned()]),
            "only the runtime hears it"
        );
    }
    let words: Vec<(String, bool)> = heard(&seen).into_iter().map(|(_, w, f)| (w, f)).collect();
    assert_eq!(
        words,
        [
            ("hello".to_owned(), false),
            ("hello there".to_owned(), false),
            ("hello there".to_owned(), true),
        ]
    );
    let capturing = seen
        .iter()
        .find(|s| s.name() == "audio.capturing" && s.data()["captures"][0].is_object())
        .expect("the runtime hears the capture in force");
    assert_eq!(capturing.data()["captures"][0]["source"], "app");
}

#[test]
fn the_meeting_on_screen_is_heard_when_no_app_is_named() {
    let desk = desk("audio-app-meeting", &[], true, true);
    let started = start(&desk, "desk", json!({}), true).unwrap();
    assert_eq!(
        started["app"]["pid"], ZOOM_PID,
        "the meeting, not Safari in front"
    );
    assert_eq!(desk.sound.opened()[0].pid, ZOOM_PID);
}

#[test]
fn lines_start_again_after_a_pause() {
    let script = [(2, "Hello"), (4, "Hello, are you there?")];
    let desk = desk("audio-app-lines", &script, false, true);
    let deliveries = desk.core.events().subscribe_addressed();
    let started = start(&desk, "desk", json!({ "pid": ZOOM_PID }), true).unwrap();
    let capture = started["captureId"].as_str().unwrap().to_owned();
    // Words at frame 4, a pause, then the next line's words at its own fourth frame.
    play(&desk, 4 + PAUSE + 6);
    stop(&desk, &capture);

    let lines = heard(&drain(&deliveries));
    let of = |n: u64| -> Vec<(String, bool)> {
        (lines.iter())
            .filter(|(line, _, _)| *line == Some(n))
            .map(|(_, w, f)| (w.clone(), *f))
            .collect()
    };
    let first = [
        ("Hello".to_owned(), false),
        ("Hello, are you there?".to_owned(), false),
        ("Hello, are you there?".to_owned(), true),
    ];
    assert_eq!(of(0), first, "{lines:?}");
    assert_eq!(of(1), first, "the next line, from its own words: {lines:?}");
    assert!(lines.iter().all(|(line, _, _)| line.is_some()), "{lines:?}");
    assert_eq!(desk.words.started(), 2);
    assert_eq!(desk.words.running(), 0);
}

#[test]
fn a_long_line_is_cut() {
    // New words every 10 frames (200 ms): never a pause.
    let words: Vec<String> = (1..=60).map(|n| format!("w{n}")).collect();
    let script: Vec<(usize, String)> = (1..=60).map(|n| (n * 10, words[..n].join(" "))).collect();
    let script: Vec<(usize, &str)> = script.iter().map(|(n, w)| (*n, w.as_str())).collect();
    let desk = desk("audio-app-long", &script, false, true);
    let deliveries = desk.core.events().subscribe_addressed();
    let started = start(&desk, "desk", json!({ "pid": ZOOM_PID }), true).unwrap();
    let capture = started["captureId"].as_str().unwrap().to_owned();
    play(&desk, LONGEST + 30);
    stop(&desk, &capture);

    let lines = heard(&drain(&deliveries));
    let finals: Vec<(Option<u64>, String)> = (lines.iter())
        .filter(|(_, _, last)| *last)
        .map(|(line, w, _)| (*line, w.clone()))
        .collect();
    assert_eq!(finals.len(), 2, "{finals:?}");
    assert_eq!(finals[0].0, Some(0));
    assert_eq!(
        finals[0].1,
        words[..LONGEST / 10].join(" "),
        "cut at the longest line"
    );
    assert_eq!(finals[1].0, Some(1));
    assert_eq!(desk.words.started(), 2);
}

#[test]
fn without_app_sound_it_is_unsupported() {
    let desk = desk("audio-app-none", &[], true, false);
    let refused = start(&desk, "desk", json!({}), true).unwrap_err();
    assert_eq!(refused.code, ErrorCode::Unsupported);
    assert_eq!(desk.core.capture_count(), 0);
}

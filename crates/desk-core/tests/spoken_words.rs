//! Acceptance tests of #1318 (ADR 0696): the desk's own ear starts each transcribing capture with
//! the person's words, gathered fresh, so a word they add is heard at the next capture; an app's
//! capture is heard plain, as is her name. Over a fake input and a fake recogniser, so no test
//! opens a microphone and nothing leaves the computer.

mod support;

use std::fs;
use std::path::Path;
use std::sync::Arc;

use desk_bridge::AppStatus;
use desk_core::Core;
use desk_sys::audio::InputDevice;
use desk_sys::audio::fake::FakeInput;
use desk_sys::speech::fake::FakeRecogniser;
use serde_json::{Value, json};
use support::{call, grant, home, roots};

const HELLO: &str = "example.hello";

fn scope() -> Value {
    json!({ "permission": "audio:capture" })
}

fn desk(tag: &str) -> (Core, Arc<FakeRecogniser>) {
    let home = home(tag);
    let input = Arc::new(FakeInput::new().with_devices(vec![InputDevice {
        id: "fake:mic".to_owned(),
        name: "Fake mic".to_owned(),
        default: true,
        sample_rate: 16_000,
        channels: 1,
    }]));
    let speech = Arc::new(FakeRecogniser::new());
    let core = Core::new(roots(&home))
        .with_audio(input)
        .with_speech(speech.clone());
    install(&core, &home);
    grant(&core, "desk", scope());
    grant(&core, HELLO, scope());
    (core, speech)
}

fn install(core: &Core, home: &Path) {
    let dir = home.join("apps").join(HELLO);
    fs::create_dir_all(dir.join("ui")).unwrap();
    fs::write(dir.join("ui/index.html"), "<p>hello</p>").unwrap();
    let manifest = json!({
        "id": HELLO, "version": "0.1.0", "kind": "ui", "entry": "ui/index.html",
        "surfaces": [{ "id": "main", "placement": "center" }],
        "permissions": [{ "permission": "audio:capture" }, { "permission": "ui:surface" }],
    });
    fs::write(dir.join("app.json"), manifest.to_string()).unwrap();
    let info = core.install_app(&dir, false);
    assert_eq!(info.status, AppStatus::Ready, "{:?}", info.error);
}

fn set_words(core: &Core, words: Value) {
    let params = json!({ "key": "eris.words", "value": words });
    call(core, "desk", "settings.set", params).unwrap();
}

/// One capture by `caller`, started and stopped: the words its recogniser started with.
fn capture(core: &Core, speech: &FakeRecogniser, caller: &str) -> Vec<String> {
    let params = json!({ "scope": scope(), "transcribe": { "lang": "ko" } });
    let started = call(core, caller, "audio.capture.start", params).unwrap();
    let stop = json!({ "captureId": started["captureId"], "scope": scope() });
    call(core, caller, "audio.capture.stop", stop).unwrap();
    speech
        .words()
        .last()
        .cloned()
        .expect("the recogniser started")
}

#[test]
fn the_desks_own_ear_starts_with_the_persons_words() {
    let (core, speech) = desk("spoken-words-own");
    set_words(&core, json!(["Kairos", "Orbis", " ", "Kairos"]));
    let words = capture(&core, &speech, "desk");
    assert_eq!(
        &words[..2],
        ["Kairos", "Orbis"],
        "their own words first, once each"
    );
}

#[test]
fn a_new_word_is_heard_at_the_next_capture() {
    let (core, speech) = desk("spoken-words-fresh");
    assert!(!capture(&core, &speech, "desk").contains(&"Aurora".to_owned()));
    // Typed in Settings as one line, comma separated.
    set_words(&core, json!("Aurora, 영화 모드"));
    let words = capture(&core, &speech, "desk");
    assert_eq!(&words[..2], ["Aurora", "영화 모드"]);
    // A phrase taught for a run of steps (ADR 0622) is heard from the next capture on.
    let protocols = json!([{ "phrase": "출근 준비", "steps": [] }]);
    let params = json!({ "key": "eris.protocols", "value": protocols });
    call(&core, "desk", "settings.set", params).unwrap();
    assert!(capture(&core, &speech, "desk").contains(&"출근 준비".to_owned()));
}

#[test]
fn an_apps_capture_is_heard_plain() {
    let (core, speech) = desk("spoken-words-plain");
    set_words(&core, json!(["Kairos"]));
    assert!(capture(&core, &speech, HELLO).is_empty());
}

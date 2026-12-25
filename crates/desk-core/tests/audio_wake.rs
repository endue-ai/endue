//! Wake captures (ADR 0503) over a fake input playing recorded speech and a scripted recogniser:
//! nothing reaches the caller before her name, and the recogniser does not start; after it one
//! `audio.wake`, then the line's frames and words. Her name is learned from three sayings kept in
//! the caller's own store, never as audio, and learning needs the wake-word scope.

mod support;

use std::fs;
use std::path::Path;
use std::sync::Arc;
use std::time::Duration;

use base64::Engine as _;
use desk_bridge::{AppStatus, ErrorCode};
use desk_core::Core;
use desk_sys::audio::InputDevice;
use desk_sys::audio::fake::FakeInput;
use desk_sys::speech::fake::FakeRecogniser;
use serde_json::{Value, json};
use support::{Seen, call, drain, grant, home, roots, wait_for};

const MIC: &str = "fake:mic";
const HELLO: &str = "example.hello";
/// An app that may capture but not listen for a wake word.
const OTHER: &str = "example.other";
const FIXTURES: &str = concat!(
    env!("CARGO_MANIFEST_DIR"),
    "/../desk-sys/tests/fixtures/wake"
);

fn wake_scope() -> Value {
    json!({ "permission": "audio:capture", "wakeWord": true })
}

/// The samples of a fixture: 16 kHz mono μ-law.
fn wav(name: &str) -> Vec<i16> {
    let bytes = fs::read(format!("{FIXTURES}/{name}.wav")).unwrap();
    let data = bytes.windows(4).position(|w| w == b"data").unwrap();
    let len = u32::from_le_bytes(bytes[data + 4..data + 8].try_into().unwrap()) as usize;
    bytes[data + 8..data + 8 + len]
        .iter()
        .map(|&byte| {
            let b = !byte;
            let magnitude = ((i32::from(b & 0x0f) << 3) + 0x84) << ((b >> 4) & 7);
            let sample = magnitude - 0x84;
            (if b & 0x80 != 0 { -sample } else { sample }) as i16
        })
        .collect()
}

fn pcm(samples: &[i16]) -> String {
    let bytes: Vec<u8> = samples.iter().flat_map(|s| s.to_le_bytes()).collect();
    base64::engine::general_purpose::STANDARD.encode(bytes)
}

fn install(core: &Core, home: &Path, id: &str, permission: Value) {
    let dir = home.join("apps").join(id);
    fs::create_dir_all(dir.join("ui")).unwrap();
    fs::write(dir.join("ui/index.html"), "<p>hello</p>").unwrap();
    let manifest = json!({
        "id": id, "version": "0.1.0", "kind": "ui", "entry": "ui/index.html",
        "surfaces": [{ "id": "main", "placement": "center" }],
        "permissions": [permission],
    });
    fs::write(dir.join("app.json"), manifest.to_string()).unwrap();
    let info = core.install_app(&dir, false);
    assert_eq!(info.status, AppStatus::Ready, "{:?}", info.error);
}

struct Desk {
    core: Core,
    input: Arc<FakeInput>,
    words: Arc<FakeRecogniser>,
}

fn desk(tag: &str, store: Option<&Path>) -> Desk {
    let home = home(tag);
    let input = Arc::new(FakeInput::new().with_devices(vec![InputDevice {
        id: MIC.to_owned(),
        name: "Fake mic".to_owned(),
        default: true,
        sample_rate: 16_000,
        channels: 1,
    }]));
    let words = Arc::new(FakeRecogniser::new().with_script(&[(3, "open"), (6, "open notes")]));
    let mut core = Core::new(roots(&home))
        .with_audio(input.clone())
        .with_speech(words.clone());
    if let Some(store) = store {
        core = core.with_store_file(store.to_path_buf());
    }
    install(&core, &home, HELLO, wake_scope());
    install(
        &core,
        &home,
        OTHER,
        json!({ "permission": "audio:capture" }),
    );
    grant(&core, HELLO, wake_scope());
    grant(&core, OTHER, json!({ "permission": "audio:capture" }));
    Desk { core, input, words }
}

fn learn(core: &Core, name: &str) -> Result<Value, desk_bridge::BridgeError> {
    let params = json!({ "pcm": pcm(&wav(name)), "scope": wake_scope() });
    call(core, HELLO, "audio.wake.learn", params)
}

fn learn_three(core: &Core) {
    for k in 0..3 {
        let learned = learn(core, &format!("en-learn-{k}")).unwrap();
        assert_eq!(learned["sayings"], k + 1);
    }
}

fn start_wake(core: &Core) -> Result<String, desk_bridge::BridgeError> {
    let params = json!({ "scope": wake_scope(), "wakeWord": true, "transcribe": { "lang": "en" } });
    call(core, HELLO, "audio.capture.start", params)
        .map(|started| started["captureId"].as_str().unwrap().to_owned())
}

/// Play samples into the fake microphone a fifth of a second at a time, as a device would.
fn play(input: &FakeInput, samples: &[i16]) {
    for chunk in samples.chunks(3200) {
        let chunk: Vec<f32> = chunk.iter().map(|&s| f32::from(s) / 32768.0).collect();
        input.push(MIC, &chunk);
        std::thread::sleep(Duration::from_millis(15));
    }
}

/// Stop the capture and everything delivered up to its end.
fn stop_and_collect(desk: &Desk, capture: &str) -> Vec<Seen> {
    let deliveries = desk.core.events().subscribe_addressed();
    let params = json!({ "captureId": capture, "scope": wake_scope() });
    call(&desk.core, HELLO, "audio.capture.stop", params).unwrap();
    wait_for(&deliveries, "audio.ended");
    drain(&deliveries)
}

#[test]
fn a_wake_capture_sends_nothing_before_the_name() {
    let desk = desk("wake-before", None);
    learn_three(&desk.core);
    let deliveries = desk.core.events().subscribe_addressed();
    let capture = start_wake(&desk.core).unwrap();
    play(&desk.input, &wav("en-speech"));
    play(&desk.input, &wav("ko-speech"));
    let params = json!({ "captureId": capture, "scope": wake_scope() });
    call(&desk.core, HELLO, "audio.capture.stop", params).unwrap();
    wait_for(&deliveries, "audio.ended");
    let seen: Vec<Seen> = drain(&deliveries);
    for s in &seen {
        assert!(
            !matches!(s.name(), "audio.frame" | "audio.heard" | "audio.wake"),
            "{} before her name",
            s.name()
        );
    }
    assert_eq!(
        desk.words.started(),
        0,
        "the recogniser ran before her name"
    );
}

#[test]
fn the_name_wakes_and_opens_the_recogniser_for_the_line() {
    let desk = desk("wake-line", None);
    learn_three(&desk.core);
    let deliveries = desk.core.events().subscribe_addressed();
    let capture = start_wake(&desk.core).unwrap();
    play(&desk.input, &wav("en-speech"));
    play(&desk.input, &wav("en-name-0"));
    let wake = wait_for(&deliveries, "audio.wake");
    assert_eq!(
        wake.to,
        Some(vec![HELLO.to_owned()]),
        "only the caller hears it"
    );
    assert_eq!(wake.data()["captureId"], capture);
    assert!(wake.data()["confidence"].as_f64().unwrap() > 0.5);
    play(&desk.input, &vec![2000; 16_000]);
    let after = stop_and_collect(&desk, &capture);
    let before: Vec<Seen> = drain(&deliveries);
    let all: Vec<&Seen> = before.iter().chain(&after).collect();
    assert!(
        all.iter().any(|s| s.name() == "audio.frame"),
        "no frames of the line"
    );
    let heard: Vec<&str> = all
        .iter()
        .filter(|s| s.name() == "audio.heard")
        .map(|s| s.data()["text"].as_str().unwrap())
        .collect();
    assert_eq!(heard.last(), Some(&"open notes"), "{heard:?}");
    assert_eq!(desk.words.started(), 1);
    assert!(
        !all.iter().any(|s| s.name() == "audio.wake"),
        "one wake per capture"
    );
}

#[test]
fn a_wake_capture_needs_her_name_learned() {
    let store = home("wake-store").join("store.json");
    let first = desk("wake-learn", Some(&store));
    let refused = start_wake(&first.core).unwrap_err();
    assert_eq!(refused.code, ErrorCode::NotFound, "{refused:?}");
    assert_eq!(first.input.captures_opened(MIC), 0);

    let silent = json!({ "pcm": pcm(&[0; 16_000]), "scope": wake_scope() });
    let refused = call(&first.core, HELLO, "audio.wake.learn", silent).unwrap_err();
    assert_eq!(refused.code, ErrorCode::InvalidParams, "{refused:?}");

    learn_three(&first.core);
    let fourth = learn(&first.core, "en-name-1").unwrap();
    assert_eq!(fourth["sayings"], 3, "a fourth saying replaces the oldest");
    let kept = fs::read_to_string(&store).unwrap();
    assert!(
        !kept.contains(&pcm(&wav("en-name-1"))[..64]),
        "the audio was kept"
    );

    let again = desk("wake-learn-again", Some(&store));
    let capture = start_wake(&again.core).unwrap();
    let params = json!({ "captureId": capture, "scope": wake_scope() });
    call(&again.core, HELLO, "audio.capture.stop", params).unwrap();

    call(
        &again.core,
        HELLO,
        "audio.wake.forget",
        json!({ "scope": wake_scope() }),
    )
    .unwrap();
    let refused = start_wake(&again.core).unwrap_err();
    assert_eq!(refused.code, ErrorCode::NotFound, "{refused:?}");
}

#[test]
fn learning_needs_the_wake_word_scope() {
    let desk = desk("wake-scope", None);
    let params = json!({ "pcm": pcm(&wav("en-learn-0")), "scope": wake_scope() });
    let refused = call(&desk.core, OTHER, "audio.wake.learn", params).unwrap_err();
    assert_eq!(refused.code, ErrorCode::PermissionDenied, "{refused:?}");
    let forget = call(
        &desk.core,
        OTHER,
        "audio.wake.forget",
        json!({ "scope": wake_scope() }),
    );
    assert_eq!(forget.unwrap_err().code, ErrorCode::PermissionDenied);
}

//! Acceptance tests of #1283 for the `away` signal (ADR 0631) on desk-sys's fake sensor: no input
//! for the away time, a locked screen or sleeping displays make the person away and hold her
//! voice; a lock or sleep also closes her ear (`listen`); an input, unlocking or her name heard
//! brings them back; a call keeps them present. The reading's time is given (`tick_attention_at`).

#[allow(dead_code)]
#[path = "computer/fake.rs"]
mod fake;
mod support;

use std::fs;
use std::path::Path;
use std::sync::Arc;
use std::time::{Duration, SystemTime};

use base64::Engine as _;
use desk_bridge::AppStatus;
use desk_core::Core;
use desk_sys::attention::Readings;
use desk_sys::attention::fake::FakeSensor;
use desk_sys::audio::InputDevice;
use desk_sys::audio::fake::FakeInput;
use desk_sys::speech::fake::FakeRecogniser;
use fake::*;
use serde_json::{Value, json};
use support::*;

const MIC: &str = "fake:mic";
const HELLO: &str = "example.hello";
const FIXTURES: &str = concat!(
    env!("CARGO_MANIFEST_DIR"),
    "/../desk-sys/tests/fixtures/wake"
);

fn here() -> Readings {
    Readings {
        idle: Some(Duration::from_secs(1)),
        key_idle: Some(Duration::from_secs(30)),
        microphone: Some(false),
        camera: Some(false),
        screen_captured: Some(false),
        presenting: None,
        locked: Some(false),
        asleep: Some(false),
        output: None,
    }
}

fn idle(secs: u64) -> impl Fn(&mut Readings) {
    move |r| r.idle = Some(Duration::from_secs(secs))
}

struct Room {
    core: Core,
    sensor: Arc<FakeSensor>,
    t0: SystemTime,
}

impl Room {
    fn new(tag: &str) -> Self {
        let sensor = Arc::new(FakeSensor::new(here()));
        let core = core(&home(tag), &fake()).with_attention(sensor.clone());
        Self::of(core, sensor)
    }

    fn of(core: Core, sensor: Arc<FakeSensor>) -> Self {
        let t0 = SystemTime::UNIX_EPOCH + Duration::from_secs(1_800_000_000);
        Self { core, sensor, t0 }
    }

    fn at(&self, secs: f64) -> Value {
        self.core
            .tick_attention_at(self.t0 + Duration::from_secs_f64(secs));
        call(&self.core, "desk", "attention.get", json!({})).unwrap()["state"].clone()
    }

    fn through(&self, from: u64, to: u64) -> Value {
        for s in from..to {
            self.at(s as f64);
        }
        self.at(to as f64)
    }

    fn set(&self, key: &str, value: Value) {
        let params = json!({ "key": key, "value": value });
        call(&self.core, "desk", "settings.set", params).unwrap();
    }
}

fn holds(state: &Value, signal: &str) -> bool {
    state["active"].as_array().unwrap().contains(&json!(signal))
}

#[test]
fn no_input_past_the_away_time_is_away() {
    let room = Room::new("away-idle");
    room.sensor.change(idle(299));
    let state = room.at(0.0);
    assert!(!holds(&state, "away"), "{state}");
    room.sensor.change(idle(300));
    let state = room.at(1.0);
    assert!(holds(&state, "away"), "{state}");
    assert_eq!(state["voice"], false);
    assert_eq!(state["listen"], true, "no input alone keeps her ear");
    room.sensor.change(idle(0));
    let state = room.at(2.0);
    assert!(
        !holds(&state, "away"),
        "one input brings them back: {state}"
    );
    assert_eq!(state["voice"], true);
}

#[test]
fn the_away_time_is_a_setting() {
    let room = Room::new("away-setting");
    room.sensor.change(idle(60));
    assert!(!holds(&room.at(0.0), "away"), "the default is five minutes");
    room.set("eris.attention.away-after", json!(1));
    let state = room.at(1.0);
    assert!(holds(&state, "away"), "{state}");
}

#[test]
fn a_locked_or_sleeping_screen_is_away_and_closes_her_ear() {
    let room = Room::new("away-lock");
    assert_eq!(room.at(0.0)["listen"], true);
    room.sensor.change(|r| r.locked = Some(true));
    let state = room.at(1.0);
    assert!(holds(&state, "away"), "a lock counts at once: {state}");
    assert_eq!(state["voice"], false);
    assert_eq!(state["listen"], false);
    room.sensor.change(|r| r.locked = Some(false));
    let state = room.at(2.0);
    assert!(!holds(&state, "away"), "{state}");
    assert_eq!(state["listen"], true);

    room.sensor.change(|r| r.asleep = Some(true));
    let state = room.at(3.0);
    assert!(holds(&state, "away"), "{state}");
    assert_eq!(state["listen"], false);
    room.sensor.change(|r| r.asleep = Some(false));
    assert_eq!(room.at(4.0)["listen"], true);
}

#[test]
fn a_call_or_her_name_keeps_the_person_here() {
    let room = Room::new("away-call");
    room.sensor.change(|r| {
        r.microphone = Some(true);
        r.idle = Some(Duration::from_secs(400));
    });
    let state = room.through(0, 4);
    assert!(holds(&state, "meeting"), "{state}");
    assert!(!holds(&state, "away"), "a call keeps them here: {state}");

    // Her name heard is the person here, however long since they touched the computer.
    let home = home("away-name");
    let input = Arc::new(FakeInput::new().with_devices(vec![InputDevice {
        id: MIC.to_owned(),
        name: "Fake mic".to_owned(),
        default: true,
        sample_rate: 16_000,
        channels: 1,
    }]));
    let sensor = Arc::new(FakeSensor::new(here()));
    let core = core(&home, &fake())
        .with_attention(sensor.clone())
        .with_audio(input.clone())
        .with_speech(Arc::new(FakeRecogniser::new()));
    install(&core, &home);
    let room = Room::of(core, sensor);
    for k in 0..3 {
        let pcm = pcm(&wav(&format!("en-learn-{k}")));
        let params = json!({ "pcm": pcm, "scope": wake_scope() });
        call(&room.core, HELLO, "audio.wake.learn", params).unwrap();
    }
    room.sensor.change(idle(400));
    assert!(holds(&room.at(0.0), "away"));
    let deliveries = room.core.events().subscribe_addressed();
    let params = json!({ "scope": wake_scope(), "wakeWord": true, "transcribe": { "lang": "en" } });
    call(&room.core, HELLO, "audio.capture.start", params).unwrap();
    play(&input, &wav("en-name-0"));
    wait_for(&deliveries, "audio.wake");
    let state = room.at(1.0);
    assert!(!holds(&state, "away"), "her name brings them back: {state}");
    assert!(
        holds(&room.at(302.0), "away"),
        "until the away time passes again"
    );
}

#[test]
fn away_is_unknown_where_nothing_tells_it() {
    let room = Room::new("away-unknown");
    room.sensor.set(Readings::default());
    let state = room.at(0.0);
    assert!(
        state["unknown"]
            .as_array()
            .unwrap()
            .contains(&json!("away")),
        "{state}"
    );
    assert_eq!(state["listen"], true, "an ear is not closed on a guess");
}

fn wake_scope() -> Value {
    json!({ "permission": "audio:capture", "wakeWord": true })
}

fn install(core: &Core, home: &Path) {
    let dir = home.join("apps").join(HELLO);
    fs::create_dir_all(dir.join("ui")).unwrap();
    fs::write(dir.join("ui/index.html"), "<p>hello</p>").unwrap();
    let manifest = json!({
        "id": HELLO, "version": "0.1.0", "kind": "ui", "entry": "ui/index.html",
        "surfaces": [{ "id": "main", "placement": "center" }],
        "permissions": [wake_scope()],
    });
    fs::write(dir.join("app.json"), manifest.to_string()).unwrap();
    let info = core.install_app(&dir, false);
    assert_eq!(info.status, AppStatus::Ready, "{:?}", info.error);
    grant(core, HELLO, wake_scope());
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

fn play(input: &FakeInput, samples: &[i16]) {
    for chunk in samples.chunks(3200) {
        let chunk: Vec<f32> = chunk.iter().map(|&s| f32::from(s) / 32768.0).collect();
        input.push(MIC, &chunk);
        std::thread::sleep(Duration::from_millis(15));
    }
}

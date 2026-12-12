//! Acceptance tests of #1312 for where sound goes and timing notes (ADR 0632) on desk-sys's fake
//! sensor and desk-computer's fake: the state says headphones or speakers; "not then" keeps the
//! moment she spoke in (the app in front and the signals then), which holds her next time as
//! `asked` until the notes are forgotten; notes stay in the core's store on this computer.

#[allow(dead_code)]
#[path = "computer/fake.rs"]
mod fake;
mod support;

use std::path::Path;
use std::sync::Arc;
use std::time::{Duration, SystemTime};

use desk_bridge::ErrorCode;
use desk_computer::fake::FakeComputer;
use desk_core::Core;
use desk_sys::attention::fake::FakeSensor;
use desk_sys::attention::{Output, Readings};
use fake::*;
use serde_json::{Value, json};
use support::*;

const T0: u64 = 1_800_000_000;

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

fn at(secs: u64) -> SystemTime {
    SystemTime::UNIX_EPOCH + Duration::from_secs(T0 + secs)
}

fn stamp(secs: u64) -> String {
    desk_app_host::rfc3339(at(secs))
}

struct Room {
    core: Core,
    sensor: Arc<FakeSensor>,
    computer: Arc<FakeComputer>,
}

impl Room {
    fn new(home: &Path) -> Self {
        let computer = fake();
        let sensor = Arc::new(FakeSensor::new(here()));
        let core = core(home, &computer)
            .with_store_file(home.join("store.json"))
            .with_attention(sensor.clone());
        Self {
            core,
            sensor,
            computer,
        }
    }

    fn tick(&self, secs: u64) -> Value {
        self.core.tick_attention_at(at(secs));
        call(&self.core, "desk", "attention.get", json!({})).unwrap()["state"].clone()
    }

    fn note(&self, said: u64) -> Value {
        let params = json!({ "saidAt": stamp(said), "line": "빌드가 끝났어요." });
        call(&self.core, "desk", "attention.note", params).unwrap()["note"].clone()
    }

    fn notes(&self) -> Vec<Value> {
        let notes = call(&self.core, "desk", "attention.notes", json!({})).unwrap();
        notes["notes"].as_array().unwrap().clone()
    }
}

fn holds(state: &Value, signal: &str) -> bool {
    state["active"].as_array().unwrap().contains(&json!(signal))
}

#[test]
fn the_state_says_where_sound_goes() {
    let room = Room::new(&home("notes-output"));
    assert!(room.tick(0).get("output").is_none(), "unknown is left out");
    room.sensor.change(|r| r.output = Some(Output::Headphones));
    assert_eq!(room.tick(1)["output"], "headphones");
    room.sensor.change(|r| r.output = Some(Output::Speakers));
    assert_eq!(room.tick(2)["output"], "speakers");
}

#[test]
fn a_timing_note_keeps_the_moment_she_spoke_in() {
    let room = Room::new(&home("notes-moment"));
    for s in 0..=10 {
        room.tick(s);
    }
    // She spoke at 10 s with Safari in front; the person moved to TextEdit, then said "not then".
    room.computer.bring_to_front(530);
    room.tick(20);
    let note = room.note(10);
    assert_eq!(note["app"], "Safari", "{note}");
    assert_eq!(note["signals"], json!([]));
    assert_eq!(note["saidAt"], stamp(10));
    assert_eq!(note["line"], "빌드가 끝났어요.");
    room.tick(30);
    room.note(25);
    let notes = room.notes();
    assert_eq!(notes.len(), 2);
    assert_eq!(notes[0]["app"], "TextEdit", "newest first");
    for caller in [APP, MIRA, "cli"] {
        for method in ["attention.note", "attention.notes", "attention.forget"] {
            let params = if method == "attention.note" {
                json!({ "saidAt": stamp(10) })
            } else {
                json!({})
            };
            let refused = call(&room.core, caller, method, params).unwrap_err();
            assert_eq!(refused.code, ErrorCode::Forbidden, "{caller} {method}");
        }
    }
}

#[test]
fn a_noted_moment_holds_her_next_time() {
    let room = Room::new(&home("notes-hold"));
    room.tick(0);
    room.note(0);
    let state = room.tick(1);
    assert!(holds(&state, "asked"), "Safari is still in front: {state}");
    assert_eq!(state["voice"], false);
    room.computer.bring_to_front(530);
    let state = room.tick(5);
    assert!(!holds(&state, "asked"), "another app: {state}");
    assert_eq!(state["voice"], true);
    room.computer.bring_to_front(412);
    assert!(holds(&room.tick(10), "asked"));
    let params = json!({ "key": "eris.attention.asked", "value": false });
    call(&room.core, "desk", "settings.set", params).unwrap();
    assert!(!holds(&room.tick(15), "asked"), "its switch is off");
}

#[test]
fn forgetting_the_notes_frees_her() {
    let room = Room::new(&home("notes-forget"));
    room.tick(0);
    room.note(0);
    room.note(0);
    assert!(holds(&room.tick(1), "asked"));
    let forgot = call(&room.core, "desk", "attention.forget", json!({})).unwrap();
    assert_eq!(forgot["forgotten"], 2);
    assert!(room.notes().is_empty());
    assert!(!holds(&room.tick(5), "asked"));
}

#[test]
fn notes_stay_on_this_computer() {
    let home = home("notes-kept");
    {
        let room = Room::new(&home);
        room.tick(0);
        for _ in 0..205 {
            room.note(0);
        }
        assert_eq!(room.notes().len(), 200, "at most 200 are kept");
    }
    let again = Room::new(&home);
    assert_eq!(again.notes().len(), 200);
    assert_eq!(again.notes()[0]["app"], "Safari");
}

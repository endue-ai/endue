//! Acceptance tests of #1281 for attention.* (ADR 0630) on desk-sys's fake sensor and
//! desk-computer's fake: only the runtime reads the room; a meeting, a shared screen, a full-screen
//! app, typing in a burst, someone speaking, do-not-disturb and idling each hold as the computer
//! says, after a moment and until a pause; each has its switch; what cannot be read is named. The
//! reading's time is given (`tick_attention_at`), so no test waits for a clock.

#[allow(dead_code)]
#[path = "computer/fake.rs"]
mod fake;
mod support;

use std::sync::Arc;
use std::sync::mpsc::Receiver;
use std::time::{Duration, SystemTime};

use desk_bridge::ErrorCode;
use desk_computer::Rect;
use desk_computer::fake::FakeComputer;
use desk_computer::screen::Window;
use desk_core::{Core, Delivery};
use desk_sys::attention::Readings;
use desk_sys::attention::fake::FakeSensor;
use desk_sys::audio::InputDevice;
use desk_sys::audio::fake::FakeInput;
use fake::*;
use serde_json::{Value, json};
use support::*;

const ZOOM: &str = "us.zoom.xos";
const MIC: &str = "fake:mic";

/// Nothing happens: input a moment ago, devices idle, the screen not captured.
fn calm() -> Readings {
    Readings {
        idle: Some(Duration::from_secs(1)),
        key_idle: Some(Duration::from_secs(30)),
        microphone: Some(false),
        camera: Some(false),
        screen_captured: Some(false),
        presenting: None,
    }
}

struct Room {
    core: Core,
    sensor: Arc<FakeSensor>,
    computer: Arc<FakeComputer>,
    deliveries: Receiver<Delivery>,
    t0: SystemTime,
}

impl Room {
    fn new(tag: &str, computer: Arc<FakeComputer>) -> Self {
        let home = home(tag);
        let sensor = Arc::new(FakeSensor::new(calm()));
        let core = core(&home, &computer).with_attention(sensor.clone());
        let deliveries = core.events().subscribe_addressed();
        let t0 = SystemTime::UNIX_EPOCH + Duration::from_secs(1_800_000_000);
        Self {
            core,
            sensor,
            computer,
            deliveries,
            t0,
        }
    }

    /// Read the room at `secs` after the start.
    fn at(&self, secs: f64) -> Value {
        self.core
            .tick_attention_at(self.t0 + Duration::from_secs_f64(secs));
        self.state()
    }

    /// Read every second from `from` to `to`, and answer the last state.
    fn through(&self, from: u64, to: u64) -> Value {
        for s in from..to {
            self.at(s as f64);
        }
        self.at(to as f64)
    }

    fn state(&self) -> Value {
        call(&self.core, "desk", "attention.get", json!({})).unwrap()["state"].clone()
    }

    fn set(&self, key: &str, value: Value) {
        let params = json!({ "key": key, "value": value });
        call(&self.core, "desk", "settings.set", params).unwrap();
    }
}

fn active(state: &Value) -> Vec<String> {
    state["active"]
        .as_array()
        .unwrap()
        .iter()
        .map(|s| s.as_str().unwrap().to_owned())
        .collect()
}

fn holds(state: &Value, signal: &str) -> bool {
    active(state).iter().any(|s| s == signal)
}

/// Safari in front, and zoom.us running behind it.
fn with_zoom() -> Arc<FakeComputer> {
    Arc::new(
        FakeComputer::new()
            .with_apps(vec![
                app(412, "Safari", SAFARI, true),
                app(600, "zoom.us", ZOOM, false),
            ])
            .with_windows(vec![
                window(7, 412, "Safari", SAFARI, 0.0),
                window(8, 600, "zoom.us", ZOOM, 720.0),
            ]),
    )
}

fn titled(id: u32, pid: i32, app: &str, title: &str, bounds: Rect) -> Window {
    let mut w = window(id, pid, app, app, 0.0);
    w.title = Some(title.to_owned());
    w.bounds = bounds;
    w
}

#[test]
fn only_the_runtime_reads_attention() {
    let room = Room::new("attention-callers", fake());
    for caller in [APP, MIRA, "cli", "agent:eris"] {
        let refused = call(&room.core, caller, "attention.get", json!({})).unwrap_err();
        assert_eq!(refused.code, ErrorCode::Forbidden, "{caller}");
    }
    let state = room.at(0.0);
    assert_eq!(active(&state), Vec::<String>::new());
    assert_eq!(state["voice"], true);
    assert_eq!(state["hud"], true);
}

#[test]
fn a_meeting_app_in_front_is_a_meeting() {
    // Neither device can be read here, so the app in front tells.
    let room = Room::new("attention-zoom", with_zoom());
    room.sensor.change(|r| {
        r.microphone = None;
        r.camera = None;
    });
    assert!(!holds(&room.at(0.0), "meeting"));
    room.computer.bring_to_front(600);
    drain(&room.deliveries);
    assert!(!holds(&room.at(1.0), "meeting"), "a glance is no meeting");
    let state = room.through(2, 4);
    assert!(holds(&state, "meeting"), "{state}");
    assert_eq!(state["app"], "zoom.us");
    assert_eq!(state["voice"], false);
    let told = named(&room.deliveries, "attention.changed");
    assert!(!told.is_empty());
    for seen in &told {
        assert_eq!(seen.to.as_deref(), Some(&["desk".to_owned()][..]));
    }
    room.computer.bring_to_front(412);
    assert!(
        holds(&room.through(5, 8), "meeting"),
        "it ends after a pause"
    );
    let state = room.through(9, 11);
    assert!(!holds(&state, "meeting"), "{state}");
    assert_eq!(state["voice"], true);
}

#[test]
fn a_call_elsewhere_is_a_meeting() {
    let room = Room::new("attention-call", fake());
    room.sensor.change(|r| r.microphone = Some(true));
    assert!(holds(&room.through(0, 3), "meeting"));
    room.sensor.change(|r| r.microphone = Some(false));
    assert!(!holds(&room.through(4, 10), "meeting"));

    room.sensor.change(|r| r.camera = Some(true));
    assert!(holds(&room.through(11, 14), "meeting"), "the camera in use");

    // The desk's own hand tracker runs the camera: that is no call.
    let room = Room::new("attention-hands", fake());
    room.set("hands.enabled", json!(true));
    room.sensor.change(|r| r.camera = Some(true));
    let state = room.through(0, 4);
    assert!(!holds(&state, "meeting"), "{state}");
}

#[test]
fn a_shared_screen_hides_the_hud() {
    let room = Room::new("attention-share", fake());
    room.sensor.change(|r| r.screen_captured = Some(true));
    assert!(!holds(&room.at(0.0), "sharing"), "a screenshot is no share");
    let state = room.through(1, 3);
    assert!(holds(&state, "sharing"), "{state}");
    assert_eq!(state["voice"], false);
    assert_eq!(state["hud"], false);
    room.set("eris.attention.while-sharing", json!("hud"));
    assert_eq!(room.at(4.0)["hud"], true);

    // A call's sharing bar tells it where the OS cannot.
    let bar = Rect::new(600.0, 860.0, 300.0, 40.0);
    let computer = Arc::new(
        FakeComputer::new()
            .with_apps(vec![app(412, "Google Chrome", "com.google.Chrome", true)])
            .with_windows(vec![
                titled(
                    7,
                    412,
                    "Google Chrome",
                    "Inbox",
                    Rect::new(0.0, 25.0, 1440.0, 800.0),
                ),
                titled(
                    9,
                    412,
                    "Google Chrome",
                    "meet.google.com is sharing your screen.",
                    bar,
                ),
            ]),
    );
    let room = Room::new("attention-share-bar", computer);
    room.sensor.change(|r| r.screen_captured = None);
    let state = room.through(0, 3);
    assert!(holds(&state, "sharing"), "{state}");
}

#[test]
fn a_full_screen_window_in_front_is_presenting() {
    let screen = Rect::new(0.0, 0.0, 1440.0, 900.0);
    let work = Rect::new(0.0, 25.0, 1440.0, 800.0);
    let me = i32::try_from(std::process::id()).unwrap();
    let computer = Arc::new(
        FakeComputer::new()
            .with_apps(vec![
                app(700, "Keynote", "com.apple.iWork.Keynote", true),
                app(412, "Safari", SAFARI, false),
                app(me, "endue", "ai.endue.desk", false),
            ])
            .with_windows(vec![
                titled(1, 700, "Keynote", "Deck", screen),
                titled(2, 412, "Safari", "Docs", work),
                titled(3, me, "endue", "endue", screen),
            ]),
    );
    let room = Room::new("attention-present", computer);
    let state = room.through(0, 3);
    assert!(holds(&state, "presenting"), "{state}");
    assert_eq!(state["voice"], false);
    room.computer.bring_to_front(412);
    assert!(
        !holds(&room.through(4, 8), "presenting"),
        "a window in the work area"
    );
    room.computer.bring_to_front(me);
    assert!(
        !holds(&room.through(9, 13), "presenting"),
        "the desk itself"
    );
}

#[test]
fn typing_in_a_burst_holds_her_voice_until_a_pause() {
    let room = Room::new("attention-typing", fake());
    let key = |secs: f64| {
        room.sensor
            .change(|r| r.key_idle = Some(Duration::from_secs_f64(secs)))
    };
    key(0.3);
    assert!(!holds(&room.at(0.0), "typing"), "one key is no burst");
    key(5.0);
    room.at(1.0);
    key(0.2);
    room.at(2.0);
    key(0.4);
    let state = room.at(3.0);
    assert!(holds(&state, "typing"), "{state}");
    assert_eq!(state["voice"], false);
    key(1.5);
    assert!(holds(&room.at(4.0), "typing"), "a short stop is no pause");
    key(2.6);
    let state = room.at(5.0);
    assert!(!holds(&state, "typing"), "{state}");
    assert_eq!(state["voice"], true);
}

#[test]
fn speaking_holds_her_voice_until_a_pause() {
    let home = home("attention-speaking");
    let computer = fake();
    let input = Arc::new(FakeInput::new().with_devices(vec![InputDevice {
        id: MIC.to_owned(),
        name: "Fake mic".to_owned(),
        default: true,
        sample_rate: 16_000,
        channels: 1,
    }]));
    let core = core(&home, &computer)
        .with_attention(Arc::new(FakeSensor::new(calm())))
        .with_audio(input.clone());
    grant(&core, "desk", json!({ "permission": "audio:capture" }));
    let deliveries = core.events().subscribe_addressed();
    let scope = json!({ "permission": "audio:capture" });
    call(
        &core,
        "desk",
        "audio.capture.start",
        json!({ "scope": scope }),
    )
    .unwrap();
    let t0 = SystemTime::UNIX_EPOCH + Duration::from_secs(1_800_000_000);
    let tick = |secs: f64| {
        core.tick_attention_at(t0 + Duration::from_secs_f64(secs));
        call(&core, "desk", "attention.get", json!({})).unwrap()["state"].clone()
    };
    assert!(active(&tick(0.0)).is_empty());
    assert!(
        tick(0.1)["unknown"]
            .as_array()
            .unwrap()
            .contains(&json!("speaking"))
    );

    // `n` frames of 20 ms, at most ten at a time (the capture queues one second): a sine at a
    // quarter of full scale is loud, 0.002 is a quiet room.
    let push = |amplitude: f32, n: usize| {
        for _ in 0..n.div_ceil(10) {
            let samples: Vec<f32> = (0..10 * 320)
                .map(|i| amplitude * (i as f32 * 0.07).sin())
                .collect();
            let count = n.min(10);
            input.push(MIC, &samples[..count * 320]);
            for _ in 0..count {
                wait_for(&deliveries, "audio.frame");
            }
        }
    };
    // Steady hum first: never a voice.
    push(0.05, 100);
    let state = tick(1.0);
    assert!(!holds(&state, "speaking"), "{state}");
    // Then words with pauses between them.
    for _ in 0..8 {
        push(0.25, 10);
        push(0.002, 5);
    }
    let state = tick(2.0);
    assert!(holds(&state, "speaking"), "{state}");
    assert_eq!(state["voice"], false);
    assert!(holds(&tick(3.0), "speaking"), "a breath is no pause");
    let state = tick(3.6);
    assert!(!holds(&state, "speaking"), "{state}");
    assert_eq!(state["voice"], true);
}

#[test]
fn focus_idle_and_unknown_signals() {
    let room = Room::new("attention-focus", fake());
    room.set("notify.dnd", json!(true));
    let state = room.at(0.0);
    assert!(holds(&state, "focus"), "{state}");
    assert_eq!(state["voice"], false);
    room.set("notify.dnd", json!(false));
    room.sensor
        .change(|r| r.idle = Some(Duration::from_secs(61)));
    let state = room.at(1.0);
    assert_eq!(active(&state), vec!["idle".to_owned()]);
    assert_eq!(state["voice"], true, "idle holds nothing");

    room.sensor.set(Readings::default());
    let state = room.at(2.0);
    let unknown = state["unknown"].as_array().unwrap();
    for signal in ["speaking", "typing", "idle"] {
        assert!(unknown.contains(&json!(signal)), "{signal}: {state}");
    }
    // Apps and windows still tell meetings and presenting.
    assert!(!unknown.contains(&json!("meeting")), "{state}");
    assert!(!unknown.contains(&json!("presenting")), "{state}");
}

#[test]
fn each_signal_has_its_switch() {
    let room = Room::new("attention-switches", fake());
    room.sensor.set(Readings {
        idle: Some(Duration::from_secs(120)),
        key_idle: Some(Duration::from_millis(100)),
        microphone: Some(true),
        camera: Some(false),
        screen_captured: Some(true),
        presenting: Some(true),
    });
    room.set("notify.dnd", json!(true));
    let state = room.through(0, 4);
    for signal in [
        "meeting",
        "sharing",
        "presenting",
        "typing",
        "focus",
        "idle",
    ] {
        assert!(holds(&state, signal), "{signal}: {state}");
    }
    for signal in [
        "meeting",
        "sharing",
        "presenting",
        "typing",
        "focus",
        "idle",
        "speaking",
    ] {
        room.set(&format!("eris.attention.{signal}"), json!(false));
    }
    let state = room.at(5.0);
    assert!(active(&state).is_empty(), "{state}");
    assert!(state["unknown"].as_array().unwrap().is_empty(), "{state}");
    assert_eq!(state["voice"], true);
    assert_eq!(state["hud"], true);
}

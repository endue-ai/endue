//! The pointing tests' desk (ADR 0617): a core on a fake computer with a recording brain, a fake
//! microphone and recogniser, and Safari and Finder on screen. It is not a test file itself.
#![allow(dead_code)]

use std::fs;
use std::sync::mpsc::Receiver;
use std::sync::{Arc, Mutex};
use std::time::Duration;

use desk_brain::{
    Brain, BrainFailure, CreateSessionRequest, Lease, LeaseAcquireRequest, LeaseRenewRequest,
    Session, ToolResultRequest, TurnEvent, TurnRequest,
};
use desk_brain_endue::HttpBrain;
use desk_computer::Rect;
use desk_computer::apps::App;
use desk_computer::ax::Element;
use desk_computer::fake::FakeComputer;
use desk_computer::front::Front;
use desk_computer::screen::Window;
use desk_core::{BrainOptions, Core, Delivery};
use desk_sys::audio::InputDevice;
use desk_sys::audio::fake::FakeInput;
use desk_sys::audio::fake_out::FakeOutput;
use desk_sys::speech::fake::FakeRecogniser;
use serde_json::{Value, json};

use super::common::Echo;
use super::support::*;

pub const SAFARI: i32 = 501;
pub const FINDER: i32 = 504;
pub const UNDER: &str = "[Under the pointer as the line began";
pub const THERE: &str = "[There, where the pointer ended";

/// brain-echo, keeping every turn's request.
pub struct Recording {
    inner: HttpBrain,
    pub turns: Mutex<Vec<TurnRequest>>,
}

macro_rules! pass {
    ($($name:ident($($arg:ident: $ty:ty),*) -> $out:ty;)*) => {$(
        fn $name(&self, $($arg: $ty),*) -> Result<$out, BrainFailure> {
            self.inner.$name($($arg),*)
        }
    )*};
}

impl Brain for Recording {
    pass! {
        create_session(request: &CreateSessionRequest) -> Session;
        get_session(session: &str) -> Session;
        get_lease(session: &str) -> Lease;
        acquire_lease(session: &str, request: &LeaseAcquireRequest) -> Lease;
        renew_lease(session: &str, lease: &str, request: &LeaseRenewRequest) -> Lease;
        release_lease(session: &str, lease: &str) -> ();
    }
    fn create_turn(
        &self,
        session: &str,
        request: &TurnRequest,
        on: &mut dyn FnMut(TurnEvent),
    ) -> Result<(), BrainFailure> {
        self.turns.lock().unwrap().push(request.clone());
        self.inner.create_turn(session, request, on)
    }
    fn submit_tool_result(
        &self,
        session: &str,
        turn: &str,
        request: &ToolResultRequest,
        on: &mut dyn FnMut(TurnEvent),
    ) -> Result<(), BrainFailure> {
        self.inner.submit_tool_result(session, turn, request, on)
    }
}

pub struct Desk {
    pub core: Arc<Core>,
    pub brain: Arc<Recording>,
    pub deliveries: Receiver<Delivery>,
    /// The microphone, to hear frames through.
    pub input: Arc<FakeInput>,
    _echo: Echo,
}

/// A core on `fake` with a fake microphone and recogniser, whose prompter must never be asked.
pub fn desk(tag: &str, fake: Arc<FakeComputer>) -> Desk {
    desk_with(tag, fake, FakeRecogniser::new(), false)
}

/// The same with `speech`, and with the desk's own output for her voice when `voice`.
pub fn desk_with(tag: &str, fake: Arc<FakeComputer>, speech: FakeRecogniser, voice: bool) -> Desk {
    let echo = Echo::start();
    let home = home(tag);
    let file = home.join("init.yaml");
    fs::write(&file, "").unwrap();
    let brain = Arc::new(Recording {
        inner: HttpBrain::new(echo.url()).unwrap(),
        turns: Mutex::new(Vec::new()),
    });
    let options = BrainOptions {
        retry: Duration::from_millis(50),
        ..BrainOptions::default()
    };
    let mic = Arc::new(FakeInput::new().with_devices(vec![InputDevice {
        id: "fake:mic".to_owned(),
        name: "Fake mic".to_owned(),
        default: true,
        sample_rate: 16_000,
        channels: 1,
    }]));
    let mut core = Core::new(roots(&home))
        .with_prompter(NeverAsk)
        .with_init_file(file)
        .with_brain(brain.clone(), options)
        .with_computer(fake)
        .with_audio(mic.clone())
        .with_speech(Arc::new(speech));
    if voice {
        core = core.with_voice_out(Arc::new(FakeOutput::new()));
    }
    let core = Arc::new(core);
    core.route_tools();
    grant(&core, "desk", json!({ "permission": "brain:converse" }));
    grant(&core, "desk", json!({ "permission": "audio:capture" }));
    let deliveries = core.events().subscribe_addressed();
    Desk {
        core,
        brain,
        deliveries,
        input: mic,
        _echo: echo,
    }
}

pub fn app(pid: i32, name: &str, bundle: &str, active: bool) -> App {
    App {
        pid,
        name: name.to_owned(),
        bundle_id: Some(bundle.to_owned()),
        path: None,
        active,
        hidden: false,
        regular: true,
    }
}

pub fn window(id: u32, pid: i32, name: &str, title: &str, bounds: Rect) -> Window {
    Window {
        id,
        pid,
        app: name.to_owned(),
        bundle_id: None,
        title: Some(title.to_owned()),
        bounds,
        layer: 0,
        on_screen: true,
        alpha: 1.0,
    }
}

/// Safari in front on the left, a Finder window on the right (front to back).
pub fn two_apps() -> FakeComputer {
    let page = Front {
        title: Some("Release notes".to_owned()),
        selection: None,
        url: Some("https://example.com/notes".to_owned()),
        document: None,
        secure: false,
    };
    FakeComputer::new()
        .with_apps(vec![
            app(SAFARI, "Safari", "com.apple.Safari", true),
            app(FINDER, "Finder", "com.apple.finder", false),
        ])
        .with_windows(vec![
            window(
                7,
                SAFARI,
                "Safari",
                "Release notes",
                Rect::new(0.0, 25.0, 600.0, 800.0),
            ),
            window(
                42,
                FINDER,
                "Finder",
                "Downloads",
                Rect::new(700.0, 100.0, 600.0, 500.0),
            ),
        ])
        .with_front(SAFARI, Ok(page))
        .with_hit(
            Rect::new(980.0, 350.0, 20.0, 20.0),
            Element::new("AXButton").title("Close"),
        )
}

/// The desk the runtime sees: one window of its own.
pub fn snapshot() -> Value {
    json!({ "screen": { "w": 1440, "h": 875 }, "windows": [
        { "id": "w1", "x": 40, "y": 40, "w": 600, "h": 400, "z": 0,
          "panes": [{ "view": "app:example.notes", "app": "example.notes", "title": "Notes" }] }
    ] })
}

impl Desk {
    /// Move the pointer by hand to (x, y) of the main 1440 × 900 display, in points.
    pub fn point(&self, x: f64, y: f64) {
        let params = json!({ "act": "move", "x": x / 1440.0, "y": y / 900.0 });
        call(&self.core, "desk", "hands.pointer", params).unwrap();
    }

    /// Start a spoken line: a capture that transcribes.
    pub fn speak(&self) {
        let params = json!({ "scope": { "permission": "audio:capture" },
            "transcribe": { "lang": "ko" } });
        call(&self.core, "desk", "audio.capture.start", params).unwrap();
    }

    /// Say `text` with the desk and answer the desk's words the brain got with it.
    pub fn say(&self, text: &str) -> String {
        let params = json!({ "text": text, "scope": { "permission": "brain:converse" },
            "desk": snapshot() });
        let said = call(&self.core, "desk", "brain.say", params).unwrap();
        let turn = said["turnId"].as_str().unwrap().to_owned();
        loop {
            let delivery = self
                .deliveries
                .recv_timeout(Duration::from_secs(10))
                .expect("a delivery within 10 s");
            let event = serde_json::to_value(delivery.event).unwrap();
            let data = &event["data"];
            if event["event"] == "brain.turn" && data["turnId"] == turn.as_str() {
                match data["kind"].as_str() {
                    Some("completed") => break,
                    Some("error") => panic!("the turn failed: {data}"),
                    _ => {}
                }
            }
        }
        let turns = self.brain.turns.lock().unwrap();
        let last = turns.last().expect("the brain was asked");
        assert_eq!(last.message.content[1].text, text);
        last.message.content[0].text.clone()
    }
}

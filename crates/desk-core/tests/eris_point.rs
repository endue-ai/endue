//! What the person points at (ADR 0617): a line that says "this" or "there" while the hand pointer
//! or a spoken line's start points at a window tells the brain what was under the pointer (the app,
//! its window by id and frame, the control there) ahead of the app in front, and where the pointer
//! ended when it moved; a typed line with no recent pointing, or one with no pointing word, gives
//! none; over the desk's own window it names the desk window by its id.

mod common;
mod support;

use std::fs;
use std::sync::mpsc::Receiver;
use std::sync::{Arc, Mutex};
use std::time::Duration;

use common::Echo;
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
use desk_sys::speech::fake::FakeRecogniser;
use serde_json::{Value, json};
use support::*;

const SAFARI: i32 = 501;
const FINDER: i32 = 504;
const UNDER: &str = "[Under the pointer as the line began";
const THERE: &str = "[There, where the pointer ended";

/// brain-echo, keeping every turn's request.
struct Recording {
    inner: HttpBrain,
    turns: Mutex<Vec<TurnRequest>>,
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

struct Desk {
    core: Arc<Core>,
    brain: Arc<Recording>,
    deliveries: Receiver<Delivery>,
    _echo: Echo,
}

/// A core on `fake` with a fake microphone and recogniser, whose prompter must never be asked.
fn desk(tag: &str, fake: Arc<FakeComputer>) -> Desk {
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
    let mic = FakeInput::new().with_devices(vec![InputDevice {
        id: "fake:mic".to_owned(),
        name: "Fake mic".to_owned(),
        default: true,
        sample_rate: 16_000,
        channels: 1,
    }]);
    let core = Core::new(roots(&home))
        .with_prompter(NeverAsk)
        .with_init_file(file)
        .with_brain(brain.clone(), options)
        .with_computer(fake)
        .with_audio(Arc::new(mic))
        .with_speech(Arc::new(FakeRecogniser::new()));
    let core = Arc::new(core);
    core.route_tools();
    grant(&core, "desk", json!({ "permission": "brain:converse" }));
    grant(&core, "desk", json!({ "permission": "audio:capture" }));
    let deliveries = core.events().subscribe_addressed();
    Desk {
        core,
        brain,
        deliveries,
        _echo: echo,
    }
}

fn app(pid: i32, name: &str, bundle: &str, active: bool) -> App {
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

fn window(id: u32, pid: i32, name: &str, title: &str, bounds: Rect) -> Window {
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
fn two_apps() -> FakeComputer {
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
fn snapshot() -> Value {
    json!({ "screen": { "w": 1440, "h": 875 }, "windows": [
        { "id": "w1", "x": 40, "y": 40, "w": 600, "h": 400, "z": 0,
          "panes": [{ "view": "app:example.notes", "app": "example.notes", "title": "Notes" }] }
    ] })
}

impl Desk {
    /// Move the pointer by hand to (x, y) of the main 1440 × 900 display, in points.
    fn point(&self, x: f64, y: f64) {
        let params = json!({ "act": "move", "x": x / 1440.0, "y": y / 900.0 });
        call(&self.core, "desk", "hands.pointer", params).unwrap();
    }

    /// Start a spoken line: a capture that transcribes.
    fn speak(&self) {
        let params = json!({ "scope": { "permission": "audio:capture" },
            "transcribe": { "lang": "ko" } });
        call(&self.core, "desk", "audio.capture.start", params).unwrap();
    }

    /// Say `text` with the desk and answer the desk's words the brain got with it.
    fn say(&self, text: &str) -> String {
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

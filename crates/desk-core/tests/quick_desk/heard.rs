//! The quick desk with a microphone and a recogniser that says how sure it was of its final words
//! (ADR 0876), and brain-echo's brain keeping what each turn told it.

use std::sync::mpsc::Receiver;
use std::sync::{Arc, Mutex};

use desk_brain::{
    Brain, BrainFailure, CreateSessionRequest, Lease, LeaseAcquireRequest, LeaseRenewRequest,
    Session, ToolResultRequest, TurnEvent, TurnRequest,
};
use desk_brain_endue::HttpBrain;
use desk_core::{Core, Delivery};
use desk_sys::audio::InputDevice;
use desk_sys::audio::fake::FakeInput;
use desk_sys::speech::fake::FakeRecogniser;
use serde_json::json;

use super::super::common::Echo;
use super::super::support::*;

const MIC: &str = "fake:mic";

/// brain-echo, keeping each turn's request.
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

impl Recording {
    pub fn on(echo: &Echo) -> Self {
        Self {
            inner: HttpBrain::new(echo.url()).unwrap(),
            turns: Mutex::default(),
        }
    }

    /// The facts the last turn told the brain, as (id, text).
    pub fn last_facts(&self) -> Vec<(String, String)> {
        let turns = self.turns.lock().unwrap();
        let last = turns.last().and_then(|turn| turn.context.clone());
        let facts = last.and_then(|context| context.facts).unwrap_or_default();
        facts.into_iter().map(|fact| (fact.id, fact.text)).collect()
    }
}

/// What the desk heard with: its microphone, its recogniser, and the brain's record.
pub struct Ear {
    pub input: Arc<FakeInput>,
    pub brain: Arc<Recording>,
}

/// The quick desk on brain-echo, hearing with `speech`; no decision model.
pub fn desk_heard(
    tag: &str,
    echo: &Echo,
    speech: Arc<FakeRecogniser>,
) -> (Arc<Core>, Receiver<Delivery>, Ear) {
    let input = Arc::new(FakeInput::new().with_devices(vec![InputDevice {
        id: MIC.to_owned(),
        name: "Fake mic".to_owned(),
        default: true,
        sample_rate: 16_000,
        channels: 1,
    }]));
    let brain = Arc::new(Recording::on(echo));
    let mic = Arc::clone(&input);
    let tune = move |core: Core| core.with_audio(mic).with_speech(speech);
    let (core, deliveries) = super::desk_with(&home(tag), brain.clone(), None, false, tune);
    grant(&core, "desk", json!({ "permission": "audio:capture" }));
    (core, deliveries, Ear { input, brain })
}

/// The desk's own ear hears one line in `lang`: a capture fed `frames` 20 ms frames, then stopped,
/// waiting for its final words.
pub fn hear_line(
    core: &Core,
    deliveries: &Receiver<Delivery>,
    ear: &Ear,
    lang: &str,
    frames: usize,
) {
    let scope = json!({ "permission": "audio:capture" });
    let params = json!({ "scope": scope, "transcribe": { "lang": lang } });
    let started = call(core, "desk", "audio.capture.start", params).unwrap();
    let capture = started["captureId"].clone();
    ear.input.push(MIC, &vec![0.25; 320 * frames]);
    // The words so far: every frame was read.
    loop {
        let seen = wait_for(deliveries, "audio.heard");
        if seen.data()["captureId"] == capture && seen.data()["final"] == false {
            break;
        }
    }
    let stop = json!({ "captureId": capture, "scope": scope });
    call(core, "desk", "audio.capture.stop", stop).unwrap();
    loop {
        let seen = wait_for(deliveries, "audio.heard");
        if seen.data()["captureId"] == capture && seen.data()["final"] == true {
            return;
        }
    }
}

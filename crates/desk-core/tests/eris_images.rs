//! Pictures in Eris's turn (ADR 0466): a command's answer that holds `image` and `mediaType` reaches
//! a brain that takes pictures as an image part, never as text; a brain that does not gets the
//! words and one line; a turn holds at most four whole screens' worth of pictures, twelve at most and
//! 8 MiB of them, the oldest giving way and told of in a line; and no picture is kept in memory or in
//! the log.

mod common;
mod eris_brain;
mod support;

use std::sync::{Arc, Mutex};

use base64::Engine;
use common::Echo;
use desk_brain::{
    Brain, BrainFailure, ContentPart, CreateSessionRequest, Lease, LeaseAcquireRequest,
    LeaseRenewRequest, SENT_AS_PICTURE, Session, SessionCapabilities, ToolResultRequest, TurnEvent,
    TurnRequest, TurnStartedEvent,
};
use desk_brain_endue::HttpBrain;
use serde_json::{Value, json};
use support::*;

use eris_brain::*;

const PNG: &str = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";

/// brain-echo for sessions and leases; its sessions take pictures when `takes`. A turn calls
/// `example_mail_latest` `calls` times, keeping every result it is sent, then says it is done.
struct Seeing {
    inner: HttpBrain,
    takes: bool,
    calls: usize,
    results: Mutex<Vec<ToolResultRequest>>,
}

macro_rules! pass {
    ($($name:ident($($arg:ident: $ty:ty),*) -> $out:ty;)*) => {$(
        fn $name(&self, $($arg: $ty),*) -> Result<$out, BrainFailure> {
            self.inner.$name($($arg),*)
        }
    )*};
}

impl Seeing {
    fn shown(&self, mut session: Session) -> Session {
        session.capabilities = Some(SessionCapabilities {
            images: Some(self.takes),
            window: None,
        });
        session
    }
}

impl Brain for Seeing {
    pass! {
        get_lease(session: &str) -> Lease;
        acquire_lease(session: &str, request: &LeaseAcquireRequest) -> Lease;
        renew_lease(session: &str, lease: &str, request: &LeaseRenewRequest) -> Lease;
        release_lease(session: &str, lease: &str) -> ();
    }
    fn create_session(&self, request: &CreateSessionRequest) -> Result<Session, BrainFailure> {
        self.inner.create_session(request).map(|s| self.shown(s))
    }
    fn get_session(&self, session: &str) -> Result<Session, BrainFailure> {
        self.inner.get_session(session).map(|s| self.shown(s))
    }
    fn create_turn(
        &self,
        _session: &str,
        _request: &TurnRequest,
        on: &mut dyn FnMut(TurnEvent),
    ) -> Result<(), BrainFailure> {
        on(TurnEvent::TurnStarted(TurnStartedEvent {
            r#type: Default::default(),
            turn_id: "turn1".to_owned(),
        }));
        ask_latest("turn1", 1, on);
        Ok(())
    }
    fn submit_tool_result(
        &self,
        _session: &str,
        turn: &str,
        request: &ToolResultRequest,
        on: &mut dyn FnMut(TurnEvent),
    ) -> Result<(), BrainFailure> {
        let mut results = self.results.lock().unwrap();
        results.push(request.clone());
        if results.len() < self.calls {
            ask_latest(turn, results.len() + 1, on);
            return Ok(());
        }
        on(event(turn, "text.delta", json!({ "text": "I looked." })));
        on(event(
            turn,
            "turn.completed",
            json!({ "stopReason": "end_turn" }),
        ));
        Ok(())
    }
}

/// A turn on a brain that `takes` pictures or not, whose `calls` calls each answer `picture`.
/// The brain, the core and brain-echo, which lives as long as they are used.
fn turn_with(
    tag: &str,
    takes: bool,
    calls: usize,
    picture: &str,
) -> (Arc<Seeing>, Arc<desk_core::Core>, Echo) {
    let echo = Echo::start();
    let home = home(tag);
    let brain = Arc::new(Seeing {
        inner: HttpBrain::new(echo.url()).unwrap(),
        takes,
        calls,
        results: Mutex::default(),
    });
    let (core, deliveries) = core_remembering(brain.clone(), &home);
    let turn = say(&core, "what does the picture in the front window show?");
    let answer = json!({ "result": { "about": "picture 1, Preview \"사진\"", "app": "Preview",
        "image": picture, "mediaType": "image/png" } });
    let steps = play_with(&core, &deliveries, &turn, &answer);
    assert_eq!(steps.last().unwrap()["kind"], "completed", "{steps:?}");
    (brain, core, echo)
}

fn images(request: &ToolResultRequest) -> Vec<&str> {
    let parts = request.content.iter().flatten();
    parts
        .filter_map(|p| p.as_image())
        .map(|i| i.data.as_str())
        .collect()
}

fn lines(request: &ToolResultRequest) -> Vec<&str> {
    let parts = request.content.iter().flatten();
    parts.filter_map(ContentPart::as_text).collect()
}

#[test]
fn a_screenshot_reaches_the_brain_as_an_image_not_as_text() {
    let (brain, _core, _echo) = turn_with("eris-images-sent", true, 1, PNG);
    let results = brain.results.lock().unwrap();
    let sent = &results[0];
    assert_eq!(images(sent), [PNG]);
    let part = sent.content.as_ref().unwrap()[0].as_image().unwrap();
    assert_eq!(part.media_type.as_str(), "image/png");
    assert_eq!(sent.output["image"], SENT_AS_PICTURE);
    assert_eq!(
        sent.output["app"], "Preview",
        "the rest of the answer is kept"
    );
    assert!(!sent.output.to_string().contains(PNG), "{}", sent.output);
}

#[test]
fn a_brain_without_images_gets_words_and_one_line() {
    let (brain, _core, _echo) = turn_with("eris-images-blind", false, 1, PNG);
    let results = brain.results.lock().unwrap();
    let sent = &results[0];
    assert_eq!(sent.content, None);
    let line = sent.output["image"].as_str().unwrap();
    assert!(
        line.contains("left out") && line.contains("cannot see"),
        "{line}"
    );
    let wire = serde_json::to_string(sent).unwrap();
    assert!(!wire.contains(PNG), "{wire}");
}

/// A PNG of `width` by `height` pixels as far as its first bytes say, `bytes` long.
fn png(width: u32, height: u32, bytes: usize) -> String {
    let mut png = b"\x89PNG\r\n\x1a\n\0\0\0\rIHDR".to_vec();
    png.extend([width, height].map(u32::to_be_bytes).concat());
    png.resize(bytes, 0);
    base64::engine::general_purpose::STANDARD.encode(&png)
}

#[test]
fn a_turn_keeps_at_most_its_pictures_oldest_dropped() {
    // Six whole screens: the fifth and sixth each push the oldest out, and say so.
    let screen = png(1280, 800, 64);
    let (brain, _core, _echo) = turn_with("eris-images-count", true, 6, &screen);
    let results = brain.results.lock().unwrap();
    assert_eq!(results.len(), 6);
    for sent in &results[..4] {
        assert_eq!((images(sent), lines(sent).len()), (vec![&*screen], 0));
    }
    for sent in &results[4..] {
        assert_eq!(images(sent), [&screen], "the newest is always sent");
        let said = lines(sent);
        assert_eq!(said.len(), 1);
        assert!(said[0].starts_with("(1 earlier picture(s)"), "{}", said[0]);
        assert!(said[0].contains("They showed: picture 1, Preview \"사진\"."));
    }

    // Close-ups of a tenth of that: ten of them are no more than one screen.
    let part = png(400, 256, 64);
    let (brain, _core, _echo) = turn_with("eris-images-small", true, 10, &part);
    let results = brain.results.lock().unwrap();
    assert!(results.iter().all(|sent| lines(sent).is_empty()));

    // Three of 3 MiB: the third passes 8 MiB, so the first gives way.
    let big = png(1, 1, 3 * 1024 * 1024);
    let (brain, _core, _echo) = turn_with("eris-images-bytes", true, 3, &big);
    let results = brain.results.lock().unwrap();
    assert!(lines(&results[0]).is_empty() && lines(&results[1]).is_empty());
    assert_eq!(images(&results[2]).len(), 1);
    assert!(lines(&results[2])[0].starts_with("(1 earlier picture(s)"));
}

#[test]
fn pictures_never_reach_memory_or_the_log() {
    let (_brain, core, _echo) = turn_with("eris-images-kept", true, 1, PNG);
    let params = json!({ "kind": "episode", "scope": { "permission": "memory:read" } });
    grant(&core, "desk", json!({ "permission": "memory:read" }));
    let episodes = call(&core, "desk", "memory.list", params).unwrap()["entries"].clone();
    assert_eq!(episodes.as_array().map(Vec::len), Some(1), "{episodes}");
    assert!(!episodes.to_string().contains(PNG), "{episodes}");
    grant(&core, "desk", json!({ "permission": "log:read" }));
    for channel in [Value::Null, json!("brain"), json!("perm")] {
        let mut params = json!({ "scope": { "permission": "log:read" } });
        if !channel.is_null() {
            params["channel"] = channel;
        }
        let tail = call(&core, "desk", "log.tail", params).unwrap();
        assert!(!tail.to_string().contains(PNG), "{tail}");
    }
}

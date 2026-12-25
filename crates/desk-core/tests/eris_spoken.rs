//! A spoken turn (ADR 0881): a line the person said aloud, whose answer they hear, carries one more
//! fact in its context, `desk.eris.spoken`, which tells every brain to answer as speech. A typed
//! line carries none, and only the person's own surfaces may mark a line spoken.

mod common;
mod support;

use std::fs;
use std::path::PathBuf;
use std::sync::mpsc::Receiver;
use std::sync::{Arc, Mutex};
use std::time::Duration;

use common::Echo;
use desk_brain::{
    Brain, BrainFailure, CreateSessionRequest, Lease, LeaseAcquireRequest, LeaseRenewRequest,
    Session, ToolResultRequest, TurnEvent, TurnRequest,
};
use desk_brain_endue::HttpBrain;
use desk_core::{BrainOptions, Core, Delivery};
use serde_json::json;
use support::*;

const SPOKEN: &str = "desk.eris.spoken";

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
    home: PathBuf,
    _echo: Echo,
}

fn desk(tag: &str, routed: bool) -> Desk {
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
    let core = Core::new(roots(&home))
        .with_prompter(NeverAsk)
        .with_init_file(file)
        .with_brain(brain.clone(), options);
    let core = Arc::new(core);
    if routed {
        core.route_tools();
    }
    grant(&core, "desk", json!({ "permission": "brain:converse" }));
    let deliveries = core.events().subscribe_addressed();
    Desk {
        core,
        brain,
        deliveries,
        home,
        _echo: echo,
    }
}

impl Desk {
    /// `caller` says `text`, with `spoken` when given; the facts of the turn's context, by id.
    fn facts(&self, caller: &str, text: &str, spoken: Option<bool>) -> Vec<(String, String)> {
        let mut params = json!({ "text": text, "scope": { "permission": "brain:converse" } });
        if let Some(spoken) = spoken {
            params["spoken"] = json!(spoken);
        }
        let said = call(&self.core, caller, "brain.say", params).unwrap();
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
        let context = turns.last().unwrap().context.clone();
        let facts = context.and_then(|c| c.facts).unwrap_or_default();
        facts.into_iter().map(|f| (f.id, f.text)).collect()
    }
}

fn spoken(facts: &[(String, String)]) -> Option<&str> {
    let mut found = facts.iter().filter(|(id, _)| id == SPOKEN);
    let first = found.next().map(|(_, text)| text.as_str());
    assert!(found.next().is_none(), "one spoken fact at most: {facts:?}");
    first
}

#[test]
fn a_spoken_line_tells_the_brain_to_answer_as_speech_and_a_typed_one_does_not() {
    let desk = desk("eris-spoken", true);
    let typed = desk.facts("desk", "what's on my calendar tomorrow", None);
    assert_eq!(spoken(&typed), None, "{typed:?}");
    let said = desk.facts("desk", "내일 일정 뭐야", Some(true));
    let fact = spoken(&said).expect("the spoken fact");
    for words in [
        "aloud", "short", "Markdown", "list", "code", "link", "path", "words",
    ] {
        assert!(fact.contains(words), "{words:?} in {fact}");
    }
    // The rest of her context is the same: only the one fact is added.
    let rest: Vec<_> = said.iter().filter(|(id, _)| id != SPOKEN).collect();
    let typed_ids: Vec<&String> = typed.iter().map(|(id, _)| id).collect();
    let said_ids: Vec<&String> = rest.iter().map(|(id, _)| id).collect();
    assert_eq!(said_ids, typed_ids);
    // `false` is a typed line, and a typed line after a spoken one carries nothing of it.
    assert_eq!(
        spoken(&desk.facts("desk", "and the day after", Some(false))),
        None
    );
    assert_eq!(spoken(&desk.facts("desk", "thanks", None)), None);
}

#[test]
fn a_desk_without_its_tools_still_hears_that_the_line_was_spoken() {
    // No tools routed: the context carries the reply language alone, and the spoken fact.
    let desk = desk("eris-spoken-plain", false);
    let said = desk.facts("desk", "what time is it", Some(true));
    assert!(spoken(&said).is_some(), "{said:?}");
    assert_eq!(spoken(&desk.facts("desk", "what time is it", None)), None);
}

#[test]
fn only_the_persons_own_surfaces_mark_a_line_spoken() {
    let desk = desk("eris-spoken-app", true);
    let converse = json!({ "permission": "brain:converse" });
    install_hello_declaring(&desk.core, &desk.home, json!([converse.clone()]));
    grant(&desk.core, "example.hello", converse);
    let app = desk.facts("example.hello", "read this to me", Some(true));
    assert_eq!(spoken(&app), None, "{app:?}");
}

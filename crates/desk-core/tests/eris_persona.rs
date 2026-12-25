//! Eris's character (ADR 0616): every turn carries one persona, how she addresses the person and
//! how much she says, as facts of its context, so every brain the desk asks reads the same Eris.
//! The person sets the address and the talk in the desk's settings; nothing else is kept.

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
use desk_core::{BrainOptions, Core, Delivery};
use serde_json::{Value, json};
use support::*;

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

fn desk(tag: &str) -> Desk {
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
    core.route_tools();
    grant(&core, "desk", json!({ "permission": "brain:converse" }));
    let deliveries = core.events().subscribe_addressed();
    Desk {
        core,
        brain,
        deliveries,
        _echo: echo,
    }
}

impl Desk {
    /// Say `text` and answer the facts of the turn's context, by id.
    fn facts(&self, text: &str) -> Vec<(String, String)> {
        let params = json!({ "text": text, "scope": { "permission": "brain:converse" } });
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
        let context = turns.last().unwrap().context.clone().expect("a context");
        let facts = context.facts.unwrap_or_default();
        facts.into_iter().map(|f| (f.id, f.text)).collect()
    }

    fn set(&self, key: &str, value: Value) {
        let params = json!({ "key": key, "value": value });
        call(&self.core, "desk", "settings.set", params).unwrap();
    }
}

fn of<'a>(facts: &'a [(String, String)], id: &str) -> &'a str {
    facts
        .iter()
        .find(|(fact, _)| fact == id)
        .map(|(_, text)| text.as_str())
        .unwrap_or_else(|| panic!("no fact {id} in {facts:?}"))
}

#[test]
fn every_turn_carries_her_character() {
    let desk = desk("eris-persona-default");
    let facts = desk.facts("hello");
    let persona = of(&facts, "desk.eris.persona");
    for words in [
        "Eris",
        "dry wit",
        "never flatter",
        "disagree",
        "Never ask about small things",
        "do not ask whether to go ahead",
        "one short question, once",
        "let the card ask, never in words first as well",
    ] {
        assert!(persona.contains(words), "{words:?} in {persona}");
    }
    // What she must not do unasked is still said (ADR 0974).
    for act in [
        "Paying",
        "deleting for good",
        "sending or posting",
        "running code",
    ] {
        assert!(persona.contains(act), "{act:?} in {persona}");
    }
    assert_eq!(
        of(&facts, "desk.eris.address"),
        "Do not call the person by a name or a title."
    );
    assert_eq!(
        of(&facts, "desk.eris.talk"),
        "Keep answers to one or two short sentences unless the person asks for more."
    );
    let ids: Vec<&str> = facts.iter().map(|(id, _)| id.as_str()).collect();
    assert_eq!(
        ids.iter().filter(|id| id.starts_with("desk.eris.")).count(),
        3
    );
    assert_eq!(desk.facts("again"), facts, "the same every turn");
}

#[test]
fn the_form_of_address_and_talk_follow_the_settings() {
    let desk = desk("eris-persona-settings");
    desk.set("eris.address", json!("보스"));
    desk.set("eris.talk", json!("chatty"));
    let facts = desk.facts("안녕");
    assert_eq!(
        of(&facts, "desk.eris.address"),
        "Call the person \"보스\" when you address them, in every language, and by no other name or title."
    );
    assert_eq!(
        of(&facts, "desk.eris.talk"),
        "Answer in a few sentences, and add a short remark of your own when it fits."
    );

    desk.set("eris.talk", json!("normal"));
    let facts = desk.facts("안녕");
    assert_eq!(
        of(&facts, "desk.eris.talk"),
        "Answer in a few sentences, as much as the question needs."
    );

    let long = format!("Mr.\n\"Stark\" {}", "x".repeat(60));
    desk.set("eris.address", json!(long));
    desk.set("eris.talk", json!("loud"));
    let facts = desk.facts("hi");
    let address = of(&facts, "desk.eris.address");
    let quoted = address
        .strip_prefix("Call the person ")
        .and_then(|rest| rest.split(" when you address them").next())
        .unwrap();
    let name: String = serde_json::from_str(quoted).unwrap();
    assert!(name.starts_with("Mr. \"Stark\" xxx"), "{name}");
    assert_eq!(name.chars().count(), 40);
    assert!(name.ends_with('…'));
    assert!(!address.contains('\n'));
    assert!(of(&facts, "desk.eris.talk").starts_with("Keep answers to one or two"));
}

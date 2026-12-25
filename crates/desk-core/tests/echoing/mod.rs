//! A brain that says each line back and keeps the context it came with, on a core that keeps memory:
//! what a turn carries, seen from the brain's side (eris_corrections.rs, eris_meaning.rs).
#![allow(dead_code)]

use std::path::Path;
use std::sync::mpsc::Receiver;
use std::sync::{Arc, Mutex};
use std::time::Duration;

use super::common::Echo;
use super::support::*;
use desk_brain::{
    Brain, BrainFailure, CreateSessionRequest, Lease, LeaseAcquireRequest, LeaseRenewRequest,
    Session, ToolResultRequest, TurnContext, TurnEvent, TurnRequest,
};
use desk_brain_endue::HttpBrain;
use desk_core::{BrainOptions, Core, Delivery};
use desk_memory::Meaning;
use serde_json::{Value, json};

/// brain-echo for sessions and leases; each turn's context is kept and the line echoed.
pub struct Echoing {
    inner: HttpBrain,
    pub contexts: Mutex<Vec<Option<TurnContext>>>,
}

macro_rules! pass {
    ($($name:ident($($arg:ident: $ty:ty),*) -> $out:ty;)*) => {$(
        fn $name(&self, $($arg: $ty),*) -> Result<$out, BrainFailure> {
            self.inner.$name($($arg),*)
        }
    )*};
}

fn event(value: Value) -> TurnEvent {
    serde_json::from_value(value).unwrap()
}

impl Brain for Echoing {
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
        _: &str,
        request: &TurnRequest,
        on: &mut dyn FnMut(TurnEvent),
    ) -> Result<(), BrainFailure> {
        self.contexts.lock().unwrap().push(request.context.clone());
        let text = request.message.content[0].text.clone();
        on(event(json!({ "type": "turn.started", "turnId": "turn1" })));
        on(event(
            json!({ "type": "text.delta", "turnId": "turn1", "text": format!("echo: {text}") }),
        ));
        on(event(
            json!({ "type": "turn.completed", "turnId": "turn1", "stopReason": "end_turn" }),
        ));
        Ok(())
    }
    fn submit_tool_result(
        &self,
        _: &str,
        _: &str,
        _: &ToolResultRequest,
        _: &mut dyn FnMut(TurnEvent),
    ) -> Result<(), BrainFailure> {
        Ok(())
    }
}

pub fn echoing(echo: &Echo) -> Arc<Echoing> {
    Arc::new(Echoing {
        inner: HttpBrain::new(echo.url()).unwrap(),
        contexts: Mutex::default(),
    })
}

/// A shared core on `brain`, keeping memory under `home` unless `memory` is false.
pub fn core_on(brain: Arc<Echoing>, home: &Path, memory: bool) -> (Arc<Core>, Receiver<Delivery>) {
    core_with(brain, home, memory, None)
}

/// The same, finding what memory holds by what it means too.
pub fn core_with(
    brain: Arc<Echoing>,
    home: &Path,
    memory: bool,
    meaning: Option<Arc<dyn Meaning>>,
) -> (Arc<Core>, Receiver<Delivery>) {
    let options = BrainOptions {
        retry: Duration::from_millis(50),
        ..BrainOptions::default()
    };
    let mut core = Core::new(roots(home)).with_prompter(SayYes);
    if memory {
        core = core.with_memory_dir(home.join("data/memory"));
    }
    if let Some(meaning) = meaning {
        core = core.with_meaning(meaning);
    }
    let core = Arc::new(core.with_brain(brain, options));
    core.route_tools();
    for scope in [
        json!({ "permission": "brain:converse" }),
        json!({ "permission": "memory:read" }),
        json!({ "permission": "memory:write" }),
        manage(),
    ] {
        grant(&core, "desk", scope);
    }
    let deliveries = core.events().subscribe_addressed();
    (core, deliveries)
}

/// Say `text` and wait for the end of its turn: her words, and the approval cards it raised.
pub fn say(core: &Core, deliveries: &Receiver<Delivery>, text: &str) -> (String, Vec<Value>) {
    let params = json!({ "text": text, "scope": { "permission": "brain:converse" } });
    let said = call(core, "desk", "brain.say", params).unwrap();
    let turn = said["turnId"].as_str().unwrap().to_owned();
    let (mut words, mut cards) = (String::new(), Vec::new());
    loop {
        let delivery = deliveries
            .recv_timeout(Duration::from_secs(10))
            .expect("an event within 10 s");
        let seen = serde_json::to_value(&delivery.event).unwrap();
        if seen["event"] == "perm.approval" {
            cards.push(seen["data"].clone());
            let params = json!({ "approvalId": seen["data"]["approvalId"], "answer": "deny",
                "scope": manage() });
            call(core, "desk", "perm.approve", params).unwrap();
            continue;
        }
        if seen["event"] != "brain.turn" || seen["data"]["turnId"] != turn {
            continue;
        }
        match seen["data"]["kind"].as_str().unwrap_or_default() {
            "delta" => words.push_str(seen["data"]["text"].as_str().unwrap_or_default()),
            "completed" | "error" => return (words, cards),
            _ => {}
        }
    }
}

pub fn remember(core: &Core, text: &str) {
    let params = json!({ "text": text, "scope": { "permission": "memory:write" } });
    call(core, "desk", "memory.remember", params).unwrap();
}

/// The context the last turn came with.
pub fn last_context(brain: &Echoing) -> Option<TurnContext> {
    brain.contexts.lock().unwrap().last().cloned().flatten()
}

/// The facts the last turn's context carried, as `id: text`.
pub fn context_facts(brain: &Echoing) -> Vec<String> {
    let facts = last_context(brain).and_then(|context| context.facts);
    facts
        .unwrap_or_default()
        .into_iter()
        .map(|fact| format!("{}: {}", fact.id, fact.text))
        .collect()
}

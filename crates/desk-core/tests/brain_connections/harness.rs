//! The brains of the brain_connections tests: examples/brain-echo under a name (`Named`, each answer
//! `<name>: <text>`), a brain that answers nothing (`refusing`, as endue AI refuses a turn with the
//! desk's tools), connections made from a table (`Lab`), and the turn and status helpers.
#![allow(dead_code)]

use std::collections::BTreeMap;
use std::path::Path;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::mpsc::Receiver;
use std::sync::{Arc, Mutex};
use std::time::Duration;

use desk_brain::{
    Brain, BrainFailure, CreateSessionRequest, Lease, LeaseAcquireRequest, LeaseRenewRequest,
    Session, TextDeltaEvent, ToolResultRequest, TurnEvent, TurnRequest, TurnStartedEvent,
};
use desk_brain_endue::HttpBrain;
use desk_bridge::{BrainConnection, BrainConnectionsCheckResult, BrainFoundServer};
use desk_core::{BrainConnections, BrainOptions, Brains, Core, Delivery};
use serde_json::{Value, json};

use crate::common::free_port;
use crate::support::{call, grant, roots};

/// brain-echo for sessions and leases, answering every turn with `<name>: <text>`, or refusing every
/// turn as out of reach (`refuses`) while it is reachable; it counts turns.
pub struct Named {
    pub name: &'static str,
    inner: HttpBrain,
    refuses: bool,
    pub turns: AtomicUsize,
}

macro_rules! pass {
    ($($name:ident($($arg:ident: $ty:ty),*) -> $out:ty;)*) => {$(
        fn $name(&self, $($arg: $ty),*) -> Result<$out, BrainFailure> {
            self.inner.$name($($arg),*)
        }
    )*};
}

impl Brain for Named {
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
        _session: &str,
        request: &TurnRequest,
        on: &mut dyn FnMut(TurnEvent),
    ) -> Result<(), BrainFailure> {
        self.turns.fetch_add(1, Ordering::SeqCst);
        if self.refuses {
            return Err(BrainFailure::Unreachable(format!(
                "{} does not run the desk's tools",
                self.name
            )));
        }
        let text = request.message.content[0].text.clone();
        on(TurnEvent::TurnStarted(TurnStartedEvent {
            r#type: Default::default(),
            turn_id: "turn1".to_owned(),
        }));
        on(TurnEvent::TextDelta(TextDeltaEvent {
            r#type: Default::default(),
            turn_id: "turn1".to_owned(),
            text: format!("{}: {text}", self.name),
        }));
        let done = json!({ "type": "turn.completed", "turnId": "turn1", "stopReason": "end_turn" });
        on(serde_json::from_value(done).unwrap());
        Ok(())
    }
    fn submit_tool_result(
        &self,
        _: &str,
        _: &str,
        _: &ToolResultRequest,
        _: &mut dyn FnMut(TurnEvent),
    ) -> Result<(), BrainFailure> {
        unreachable!("these turns call no tools")
    }
    fn list_spaces(&self) -> Result<desk_brain::SpaceList, BrainFailure> {
        self.inner.list_spaces()
    }
}

pub fn named(name: &'static str, url: &str) -> Arc<Named> {
    Arc::new(Named {
        name,
        inner: HttpBrain::new(url).unwrap(),
        refuses: false,
        turns: AtomicUsize::new(0),
    })
}

/// A brain that can be reached and answers no turn, as endue AI a turn with the desk's tools.
pub fn refusing(name: &'static str, url: &str) -> Arc<Named> {
    Arc::new(Named {
        name,
        inner: HttpBrain::new(url).unwrap(),
        refuses: true,
        turns: AtomicUsize::new(0),
    })
}

/// A brain nothing answers at.
pub fn closed() -> Arc<dyn Brain> {
    Arc::new(HttpBrain::new(&format!("http://127.0.0.1:{}/v0", free_port())).unwrap())
}

/// Connections made from a table by id; each made one is kept with the key name it was given.
#[derive(Default)]
pub struct Lab {
    pub brains: BTreeMap<String, Arc<dyn Brain>>,
    pub made: Mutex<Vec<(String, Option<String>)>>,
}

impl Lab {
    pub fn with(mut self, id: &str, brain: Arc<dyn Brain>) -> Self {
        self.brains.insert(id.to_owned(), brain);
        self
    }
}

impl BrainConnections for Lab {
    fn make(
        &self,
        connection: &BrainConnection,
        key: Option<&str>,
    ) -> Result<Arc<dyn Brain>, String> {
        let made = (connection.id.clone(), key.map(str::to_owned));
        self.made.lock().unwrap().push(made);
        self.brains
            .get(&connection.id)
            .cloned()
            .ok_or_else(|| format!("no brain {}", connection.id))
    }

    fn check(
        &self,
        connection: &BrainConnection,
        _key: Option<&str>,
    ) -> BrainConnectionsCheckResult {
        BrainConnectionsCheckResult {
            ok: true,
            ms: 1,
            models: vec![connection.model.clone()],
            listed: true,
            tools: Some(true),
            window: None,
            error: None,
        }
    }

    fn found(&self) -> Vec<BrainFoundServer> {
        vec![BrainFoundServer {
            name: "Ollama".to_owned(),
            url: "http://127.0.0.1:11434/v1".to_owned(),
            models: vec!["qwen3:14b".to_owned()],
        }]
    }
}

/// A shared core on `brains`, with the brains' folder in `home`, reading `home/.desk/init.yaml`.
pub fn core_on(brains: Brains, home: &Path) -> (Arc<Core>, Receiver<Delivery>) {
    let options = BrainOptions {
        retry: Duration::from_millis(50),
        give_up: Duration::from_millis(400),
        ..BrainOptions::default()
    };
    let brains = brains
        .with_folder(home.join("brains"))
        .with_options(options);
    let core = Core::new(roots(home))
        .with_init_file(home.join(".desk/init.yaml"))
        .with_brains(brains);
    let core = Arc::new(core);
    core.route_tools();
    grant(&core, "desk", json!({ "permission": "brain:converse" }));
    let deliveries = core.events().subscribe_addressed();
    (core, deliveries)
}

pub fn scope() -> Value {
    json!({ "permission": "brain:converse" })
}

/// Set the runtime's `brain.<key>`.
pub fn set(core: &Core, key: &str, value: Value) {
    let params = json!({ "key": format!("brain.{key}"), "value": value });
    call(core, "desk", "settings.set", params).unwrap();
}

/// A connection for brain.connections.set.
pub fn connection(id: &str, url: &str) -> Value {
    json!({ "id": id, "kind": "openai-compatible", "name": id, "url": url, "model": "qwen3" })
}

/// Add `connection` as the runtime does, with `key` when given.
pub fn add(core: &Core, connection: Value, key: Option<&str>) -> Value {
    let mut params = json!({ "scope": scope(), "connection": connection });
    if let Some(key) = key {
        params["key"] = json!(key);
    }
    call(core, "desk", "brain.connections.set", params).unwrap()
}

pub fn status(core: &Core) -> Value {
    call(core, "desk", "brain.status", json!({ "scope": scope() })).unwrap()
}

/// Say `text` and gather the turn's kinds and its answer, up to its completed, error or offline.
pub fn turn(core: &Core, deliveries: &Receiver<Delivery>, text: &str) -> (Vec<String>, String) {
    let params = json!({ "text": text, "scope": scope() });
    let said = call(core, "desk", "brain.say", params).unwrap();
    let id = said["turnId"].clone();
    let (mut kinds, mut answer) = (Vec::new(), String::new());
    loop {
        let delivery = deliveries
            .recv_timeout(Duration::from_secs(10))
            .expect("a brain.turn within 10 s");
        let seen = serde_json::to_value(&delivery.event).unwrap();
        if seen["event"] != "brain.turn" || seen["data"]["turnId"] != id {
            continue;
        }
        let kind = seen["data"]["kind"].as_str().unwrap().to_owned();
        match kind.as_str() {
            "started" => answer.clear(),
            "delta" => answer.push_str(seen["data"]["text"].as_str().unwrap()),
            _ => {}
        }
        kinds.push(kind.clone());
        if ["completed", "error"].contains(&kind.as_str()) {
            return (kinds, answer);
        }
    }
}

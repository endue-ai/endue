//! What Eris knows of the app she lives in and the computer it runs on (ADR 0795): every turn of
//! hers carries `desk.about.app` (the build, its updates, how long it has run) and
//! `desk.about.computer` (what the computer is and how it is doing), and `desk.about.read`
//! answers the same facts as numbers, read afresh. A computer that tells nothing gives no line.

mod common;
mod support;

use std::fs;
use std::sync::mpsc::Receiver;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use common::Echo;
use desk_brain::{
    Brain, BrainFailure, CreateSessionRequest, Lease, LeaseAcquireRequest, LeaseRenewRequest,
    Session, ToolResultRequest, TurnEvent, TurnRequest,
};
use desk_brain_endue::HttpBrain;
use desk_core::{BrainOptions, Core, Delivery};
use desk_sys::system::fake::FakeSystem;
use desk_sys::system::{Disk, Load, Machine, Power, Pressure};
use serde_json::{Value, json};
use support::*;

const READ: &str = "desk.about.read";
const ASKER: &str = "example.asker";
const GIB: u64 = 1 << 30;
const WAIT: Duration = Duration::from_secs(10);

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

/// A MacBook Pro as macOS answers it.
fn mac() -> FakeSystem {
    let machine = Machine {
        os: "macOS".to_owned(),
        version: Some("26.1".to_owned()),
        build: Some("25B78".to_owned()),
        arch: "aarch64".to_owned(),
        model: Some("MacBook Pro".to_owned()),
        model_id: Some("Mac16,6".to_owned()),
        chip: Some("Apple M4 Max".to_owned()),
        cores: Some(16),
        performance_cores: Some(12),
        efficiency_cores: Some(4),
        memory: Some(48 * GIB),
    };
    let load = Load {
        up: Some(4 * 86_400 + 2 * 3_600 + 120),
        load: Some(3.214),
        memory_used: Some(31 * GIB + GIB / 5),
        pressure: Some(Pressure::Normal),
    };
    let power = Power {
        battery: false,
        charge: Some(82),
        charging: Some(true),
        minutes_left: Some(70),
    };
    FakeSystem::new()
        .with_machine(machine, load)
        .with_power(power)
        .with_disk(Disk {
            free: 412_300_000_000,
            total: 994_660_000_000,
        })
}

/// A desk on `system` (none: the core's own, which tells nothing), built as `build` says.
fn desk(tag: &str, system: Option<FakeSystem>, build: Option<(&str, Option<&str>)>) -> Desk {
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
    let mut core = Core::new(roots(&home))
        .with_prompter(NeverAsk)
        .with_init_file(file)
        .with_brain(brain.clone(), options);
    if let Some(system) = system {
        core = core.with_system(Arc::new(system));
    }
    if let Some((version, commit)) = build {
        core = core.with_build(version, commit);
    }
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

    /// `desk.about.read` as an app granted it, its cmd.answered data.
    fn read(&self) -> Value {
        grant(
            &self.core,
            ASKER,
            json!({ "permission": "cmd:invoke", "ids": [READ] }),
        );
        let scope = json!({ "permission": "cmd:invoke", "ids": [READ] });
        let params = json!({ "id": READ, "args": {}, "scope": scope });
        call(&self.core, ASKER, "cmd.invoke", params).unwrap();
        loop {
            let delivery = self.deliveries.recv_timeout(Duration::from_secs(10));
            let event = delivery.expect("cmd.answered within 10 s").event;
            let event = serde_json::to_value(event).unwrap();
            if event["event"] == "cmd.answered" {
                return event["data"].clone();
            }
        }
    }
}

fn of<'a>(facts: &'a [(String, String)], id: &str) -> Option<&'a str> {
    facts
        .iter()
        .find(|(fact, _)| fact == id)
        .map(|(_, text)| text.as_str())
}

#[test]
fn every_turn_knows_the_build_and_the_computer() {
    let desk = desk(
        "eris-about-mac",
        Some(mac()),
        Some(("v0.7.0", Some("12CA778FE01B"))),
    );
    let facts = desk.facts("지금 버전이랑 배터리 어때?");
    let app = of(&facts, "desk.about.app").expect("the app's fact");
    for words in [
        "You live in endue",
        "version 0.7.0 (commit 12ca778)",
        "it does not update itself",
        "This desk started",
    ] {
        assert!(app.contains(words), "{words:?} in {app}");
    }
    let computer = of(&facts, "desk.about.computer").expect("the computer's fact");
    for words in [
        "MacBook Pro (Mac16,6) with Apple M4 Max",
        "16 cores (12 performance, 4 efficiency)",
        "48 GB of memory",
        "macOS 26.1 (build 25B78) on aarch64",
        "battery 82%, charging, 1 h 10 min to full",
        "412 GB free of 995 GB on the disk",
        "memory 31.2 GB of 48 GB in use, pressure normal",
        "load 3.21 over the last minute",
        "on for 4 days 2 h since it started",
        "desk.about.read",
    ] {
        assert!(computer.contains(words), "{words:?} in {computer}");
    }
    // Her character still comes first, and the facts come once a turn.
    let ids: Vec<&str> = facts.iter().map(|(id, _)| id.as_str()).collect();
    assert!(ids.contains(&"desk.eris.persona"), "{ids:?}");
    assert_eq!(
        ids.iter()
            .filter(|id| id.starts_with("desk.about."))
            .count(),
        2
    );
    assert_eq!(desk.facts("again"), facts, "the same desk says the same");
}

#[test]
fn a_development_build_names_its_commit_and_a_silent_computer_only_its_time_zone() {
    let commit = "305e98764f3a6d1e2b0c9a8f7e6d5c4b3a291807";
    let dev = desk(
        "eris-about-dev",
        Some(FakeSystem::new()),
        Some(("0.0.0", Some(commit))),
    );
    let facts = dev.facts("which build is this?");
    let app = of(&facts, "desk.about.app").unwrap();
    assert!(
        app.contains("a development build from commit 305e987"),
        "{app}"
    );
    // The fake tells only that it has no battery: what it is stays untold.
    let computer = of(&facts, "desk.about.computer").unwrap();
    assert!(
        computer.starts_with("This computer. As this turn starts: no battery"),
        "{computer}"
    );

    let unknown = desk("eris-about-none", None, None);
    let facts = unknown.facts("hello");
    let app = of(&facts, "desk.about.app").unwrap();
    assert!(
        app.contains("a development build with no release version"),
        "{app}"
    );
    // A computer that tells nothing still has the desk's own clock.
    let computer = of(&facts, "desk.about.computer").unwrap();
    assert!(
        computer.starts_with("This computer. As this turn starts: time zone "),
        "{computer}"
    );
}

#[test]
fn the_read_answers_the_same_facts_as_numbers() {
    let desk = desk("eris-about-read", Some(mac()), Some(("0.7.0", None)));
    desk.core.start_connectors();
    // What the computer is comes from a thread of its own, which a busy computer runs later.
    let since = Instant::now();
    let read = loop {
        let read = desk.read();
        if !read["result"]["computer"]["model"].is_null() || since.elapsed() > WAIT {
            break read;
        }
        std::thread::sleep(Duration::from_millis(10));
    };
    assert_eq!(read["ok"], true, "{read}");
    let answer = &read["result"];
    let app = &answer["app"];
    assert_eq!(
        (app["name"].as_str(), app["version"].as_str()),
        (Some("endue"), Some("0.7.0"))
    );
    assert_eq!(app["build"], "release");
    assert!(app.get("commit").is_none(), "{app}");
    assert!(
        app["runningSeconds"].is_u64() && app["startedAt"].is_string(),
        "{app}"
    );
    let computer = &answer["computer"];
    assert_eq!(computer["model"], "MacBook Pro");
    assert_eq!(computer["chip"], "Apple M4 Max");
    assert_eq!(computer["performanceCores"], 12);
    assert_eq!(computer["memory"]["total"], 48 * GIB);
    assert_eq!(computer["memory"]["pressure"], "normal");
    assert_eq!(computer["upSeconds"], 4 * 86_400 + 2 * 3_600 + 120);
    assert_eq!(
        computer["power"],
        json!({ "battery": false, "charge": 82, "charging": true, "minutesLeft": 70 })
    );
    assert_eq!(computer["disk"]["free"], 412_300_000_000_u64);
    assert_eq!(computer["wifi"], json!({ "on": true, "network": "Home" }));
    let said = answer["said"].as_str().unwrap_or_default();
    assert!(
        said.contains("version 0.7.0,") && said.contains("MacBook Pro"),
        "{said}"
    );
    // Nothing that names the person or this one computer.
    for key in ["name", "serial", "user", "host", "address"] {
        assert!(computer.get(key).is_none(), "{key} in {computer}");
    }
}

//! cmd.tools ranks its answer for a line in any of the desk's languages, and a turn names the
//! commands the line bears on first (ADR 0495): words match by stem and partly, against the
//! titles in every language an app's messages speak; the best come first and the answer says how
//! many more matched; the same line on the same desk names the same tools; what Eris ran for a
//! like line ranks higher.

mod common;
mod support;

use std::fs;
use std::path::Path;
use std::sync::mpsc::Receiver;
use std::sync::{Arc, Mutex};
use std::time::Duration;

use common::Echo;
use desk_brain::{
    Brain, BrainFailure, CreateSessionRequest, Lease, LeaseAcquireRequest, LeaseRenewRequest,
    Session, ToolDefinition, ToolResultRequest, TurnEvent, TurnRequest,
};
use desk_brain_endue::HttpBrain;
use desk_bridge::MemoryStep;
use desk_core::{BrainOptions, Core, Delivery};
use serde_json::{Value, json};
use support::*;

const AGENT: &str = "agent:theo";

/// brain-echo, keeping the tools each turn offers.
struct Recording {
    inner: HttpBrain,
    offered: Mutex<Vec<Vec<String>>>,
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
        let tools: &[ToolDefinition] = request.tools.as_deref().unwrap_or_default();
        let names = tools.iter().map(|t| t.name.clone()).collect();
        self.offered.lock().unwrap().push(names);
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
}

fn desk(echo: &Echo, home: &Path) -> Desk {
    let file = home.join("init.yaml");
    fs::write(&file, "").unwrap();
    let brain = Arc::new(Recording {
        inner: HttpBrain::new(echo.url()).unwrap(),
        offered: Mutex::new(Vec::new()),
    });
    let options = BrainOptions {
        retry: Duration::from_millis(50),
        ..BrainOptions::default()
    };
    let core = Core::new(roots(home))
        .with_prompter(NeverAsk)
        .with_init_file(file)
        .with_memory_dir(home.join("memory"))
        .with_brain(brain.clone(), options);
    let core = Arc::new(core);
    core.route_tools();
    for permission in ["brain:converse", "perm:manage"] {
        grant(&core, "desk", json!({ "permission": permission }));
    }
    let deliveries = core.events().subscribe_addressed();
    Desk {
        core,
        brain,
        deliveries,
    }
}

/// Install app `id` with agent commands `(name, title, description)` and messages
/// `(language, { titleMessage: text })`; each command's title message is `command.<name>`, hyphens dropped.
fn app(
    core: &Core,
    home: &Path,
    id: &str,
    commands: &[(&str, &str, &str)],
    messages: &[(&str, Value)],
) {
    let dir = home.join("apps").join(id);
    fs::create_dir_all(dir.join("ui")).unwrap();
    fs::create_dir_all(dir.join("messages")).unwrap();
    fs::write(dir.join("ui/index.html"), "<p>app</p>").unwrap();
    let mut catalogs = vec![("en", json!({ "title": id }))];
    catalogs.extend(messages.iter().cloned());
    for (language, catalog) in catalogs {
        fs::write(
            dir.join(format!("messages/{language}.json")),
            catalog.to_string(),
        )
        .unwrap();
    }
    let declared: Vec<Value> = commands
        .iter()
        .map(|(name, title, description)| {
            json!({ "id": format!("{id}.{name}"), "title": title,
                "titleMessage": format!("command.{}", name.replace('-', "")), "description": description,
                "agent": true, "readOnly": true })
        })
        .collect();
    let manifest = json!({ "id": id, "version": "0.1.0", "kind": "ui", "entry": "ui/index.html",
        "messages": "messages", "contributes": { "commands": declared } });
    fs::write(dir.join("app.json"), manifest.to_string()).unwrap();
    core.install_app(&dir, false);
    for (name, title, _) in commands {
        let params = json!({ "id": format!("{id}.{name}"), "title": title });
        call(core, id, "cmd.register", params).unwrap();
    }
}

fn tools(core: &Core, params: Value) -> Value {
    call(core, AGENT, "cmd.tools", params).unwrap()
}

fn commands(answer: &Value) -> Vec<String> {
    let tools = answer["tools"].as_array().unwrap();
    tools
        .iter()
        .map(|t| t["command"].as_str().unwrap().to_owned())
        .collect()
}

fn notes(core: &Core, home: &Path) {
    app(
        core,
        home,
        "example.notes",
        &[
            (
                "append",
                "Notes: add text to a note",
                "Add text at the end of a note.",
            ),
            (
                "list",
                "Notes: list",
                "Every note in the folder whose text holds a query.",
            ),
            ("trash", "Notes: move to the bin", "Move a note to the bin."),
        ],
        &[
            (
                "ko",
                json!({ "command.append": "노트에 텍스트 추가", "command.list": "노트 목록",
            "command.trash": "노트를 휴지통으로" }),
            ),
            (
                "ja",
                json!({ "command.append": "ノートにテキストを追加", "command.list": "ノート一覧",
            "command.trash": "ノートをゴミ箱へ" }),
            ),
        ],
    );
}

#[test]
fn cmd_tools_ranks_the_best_first_and_counts_the_rest() {
    let echo = Echo::start();
    let home = home("rank-best");
    let desk = desk(&echo, &home);
    notes(&desk.core, &home);
    let answer = tools(&desk.core, json!({ "query": "add text" }));
    assert_eq!(
        commands(&answer),
        ["example.notes.append", "example.notes.list"]
    );
    assert_eq!(answer.get("more"), None, "nothing past the limit");
    let cut = tools(&desk.core, json!({ "query": "add text", "limit": 1 }));
    assert_eq!(commands(&cut), ["example.notes.append"]);
    assert_eq!(cut["more"], 1);
}

#[test]
fn words_match_by_stem_and_partly() {
    let echo = Echo::start();
    let home = home("rank-stem");
    let desk = desk(&echo, &home);
    app(
        &desk.core,
        &home,
        "example.library",
        &[
            ("open", "Open a note", "Show one note."),
            (
                "open-shelf",
                "Open the note shelf",
                "Show the shelf of notes.",
            ),
        ],
        &[],
    );
    let opening = tools(&desk.core, json!({ "query": "opening notes" }));
    assert!(
        commands(&opening).contains(&"example.library.open".to_owned()),
        "{opening}"
    );
    let partly = tools(&desk.core, json!({ "query": "opening shelves" }));
    assert_eq!(
        commands(&partly),
        ["example.library.open-shelf", "example.library.open"]
    );
}

#[test]
fn a_korean_query_finds_the_command_by_its_korean_title() {
    let echo = Echo::start();
    let home = home("rank-ko");
    let desk = desk(&echo, &home);
    notes(&desk.core, &home);
    let korean = tools(
        &desk.core,
        json!({ "query": "장보기 노트에 우유 추가해 줘" }),
    );
    assert_eq!(
        commands(&korean).first().map(String::as_str),
        Some("example.notes.append")
    );
    let japanese = tools(
        &desk.core,
        json!({ "query": "買い物ノートに牛乳を追加して" }),
    );
    assert_eq!(
        commands(&japanese).first().map(String::as_str),
        Some("example.notes.append")
    );
}

/// Forty commands of a focused app, one of an app open behind it, and a weather app that is not on
/// the desk.
fn crowded(core: &Core, home: &Path) {
    let names: Vec<(String, String, String)> = (1..=40)
        .map(|n| {
            (
                format!("c{n:02}"),
                format!("Filler: thing {n}"),
                format!("Does filler thing {n}."),
            )
        })
        .collect();
    let filler: Vec<(&str, &str, &str)> = names
        .iter()
        .map(|(a, b, c)| (a.as_str(), b.as_str(), c.as_str()))
        .collect();
    app(core, home, "example.filler", &filler, &[]);
    let behind = ("stir", "Behind: stir", "Stirs what is behind.");
    app(core, home, "example.behind", &[behind], &[]);
    app(
        core,
        home,
        "example.weather",
        &[(
            "forecast",
            "Weather: forecast",
            "The weather forecast for a place.",
        )],
        &[("ko", json!({ "command.forecast": "날씨 예보" }))],
    );
}

fn on_filler() -> Value {
    json!({ "screen": { "w": 1440, "h": 900 }, "windows": [{ "id": "w1", "x": 40, "y": 40,
        "w": 900, "h": 600, "z": 2, "focused": true,
        "panes": [{ "view": "app:example.filler", "app": "example.filler" }] },
        { "id": "w2", "x": 60, "y": 60, "w": 900, "h": 600, "z": 1,
        "panes": [{ "view": "app:example.behind", "app": "example.behind" }] }] })
}

/// The tools the turn on `line` offered, once it completed.
fn turn(desk: &Desk, line: &str) -> Vec<String> {
    let params = json!({ "text": line, "desk": on_filler(),
        "scope": { "permission": "brain:converse" } });
    let said = call(&desk.core, "desk", "brain.say", params).unwrap();
    let id = said["turnId"].as_str().unwrap().to_owned();
    loop {
        let delivery = desk
            .deliveries
            .recv_timeout(Duration::from_secs(10))
            .expect("a delivery");
        let event = serde_json::to_value(delivery.event).unwrap();
        let data = &event["data"];
        if event["event"] == "brain.turn" && data["turnId"] == id.as_str() {
            match data["kind"].as_str().unwrap() {
                "completed" => break,
                "error" => panic!("the turn failed: {data}"),
                _ => {}
            }
        }
    }
    desk.brain.offered.lock().unwrap().last().cloned().unwrap()
}

#[test]
fn a_turn_names_the_commands_the_line_bears_on_first() {
    let echo = Echo::start();
    let home = home("rank-turn");
    let desk = desk(&echo, &home);
    crowded(&desk.core, &home);
    let named = turn(&desk, "is there a forecast for tomorrow");
    let forecast = named.iter().position(|n| n == "example_weather_forecast");
    let filler = named.iter().position(|n| n.starts_with("example_filler_"));
    assert!(forecast.is_some(), "the forecast is named: {named:?}");
    assert!(
        filler.is_some(),
        "the focused app's commands follow: {named:?}"
    );
    assert!(forecast < filler, "{named:?}");
    // The first few of the app in front, whatever the line says, and no other app's to fill the turn.
    let fillers = named.iter().filter(|n| n.starts_with("example_filler_"));
    assert_eq!(fillers.count(), 8, "{named:?}");
    let behind = "example_behind_stir".to_owned();
    assert!(!named.contains(&behind), "{named:?}");
    assert!(turn(&desk, "stir it").contains(&behind));
    let korean = turn(&desk, "내일 날씨 예보 알려 줘");
    assert!(
        korean.contains(&"example_weather_forecast".to_owned()),
        "{korean:?}"
    );
}

#[test]
fn the_same_line_on_the_same_desk_names_the_same_tools() {
    let echo = Echo::start();
    let home = home("rank-same");
    let desk = desk(&echo, &home);
    crowded(&desk.core, &home);
    let first = turn(&desk, "forecast for thing 7");
    let second = turn(&desk, "forecast for thing 7");
    assert_eq!(first, second);
}

#[test]
fn a_command_that_worked_for_a_like_line_ranks_higher() {
    let echo = Echo::start();
    let home = home("rank-learned");
    let desk = desk(&echo, &home);
    app(
        &desk.core,
        &home,
        "example.jot",
        &[
            ("append", "Jot: put text in a note", "Put text in a note."),
            (
                "prepend",
                "Jot: put text in a note first",
                "Put text in a note.",
            ),
        ],
        &[],
    );
    let before = tools(
        &desk.core,
        json!({ "query": "put eggs in the shopping note" }),
    );
    assert_eq!(commands(&before)[0], "example.jot.append");
    let steps = vec![MemoryStep {
        command: "example.jot.prepend".to_owned(),
        ok: true,
    }];
    let kept = desk.core.record_episode(
        "put milk in the shopping note",
        "Done.",
        steps,
        "agent:eris",
    );
    assert!(kept.is_some(), "the desk keeps episodes");
    let after = tools(
        &desk.core,
        json!({ "query": "put eggs in the shopping note" }),
    );
    assert_eq!(commands(&after)[0], "example.jot.prepend");
}

#[test]
fn every_crowded_turn_names_her_progress_check_and_split_tools() {
    let echo = Echo::start();
    let home = home("rank-pinned");
    let desk = desk(&echo, &home);
    crowded(&desk.core, &home);
    // The runtime's own desk.eris.progress (ADR 0670): no line's words call for it.
    let progress = json!({ "id": "desk.eris.progress", "title": "Tell how far along you are",
        "agent": true, "readOnly": true, "description": "Tell the person how far along your task is." });
    call(&desk.core, "desk", "cmd.register", progress).unwrap();
    // And her check before she says a task is done (ADR 0671).
    let check = json!({ "id": "desk.eris.check", "title": "Check before saying done",
        "agent": true, "readOnly": true, "description": "Check the task against the request." });
    call(&desk.core, "desk", "cmd.register", check).unwrap();
    // And her split of a request into parts that run at once (ADR 0781).
    let split = json!({ "id": "desk.eris.split", "title": "Split a request into parts",
        "agent": true, "description": "Split this request into parts that run at the same time." });
    call(&desk.core, "desk", "cmd.register", split).unwrap();
    let named = turn(&desk, "is there a forecast for tomorrow");
    for pinned in ["desk_eris_progress", "desk_eris_check", "desk_eris_split"] {
        assert!(named.contains(&pinned.to_owned()), "{named:?}");
    }
    assert!(
        named.contains(&"example_weather_forecast".to_owned()),
        "{named:?}"
    );
}

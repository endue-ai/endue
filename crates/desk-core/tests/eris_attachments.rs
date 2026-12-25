//! What the person hands Eris with a line (ED-12, ADR 0485): a text file goes as an excerpt with
//! its path, a picture as an image part, anything else as its name, type and size; each path grants
//! a read of exactly that file for the turn; only the person attaches paths; memory keeps names.

mod common;
mod eris_brain;
mod support;

use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::sync::mpsc::Receiver;
use std::time::Duration;

use common::Echo;
use desk_brain::{
    Brain, BrainFailure, ContentPart, CreateSessionRequest, Lease, LeaseAcquireRequest,
    LeaseRenewRequest, Session, SessionCapabilities, ToolResultRequest, TurnEvent, TurnRequest,
};
use desk_core::{Core, Delivery};
use serde_json::{Value, json};
use support::*;

use eris_brain::*;

const PNG: &str = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";
const EXPLORER: &str = "endue.explorer";

/// `Errands` whose sessions take pictures when `takes`.
struct Seeing {
    inner: Arc<Errands>,
    takes: bool,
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
        session: &str,
        request: &TurnRequest,
        on: &mut dyn FnMut(TurnEvent),
    ) -> Result<(), BrainFailure> {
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

/// A core on a brain that takes pictures or not, with a built-in explorer that may read files.
type Desk = (Arc<Errands>, Arc<Core>, Receiver<Delivery>, PathBuf, Echo);

fn desk(tag: &str, takes: bool) -> Desk {
    let echo = Echo::start();
    let home = home(tag);
    let errands = errands(&echo, 1);
    let brain = Arc::new(Seeing {
        inner: errands.clone(),
        takes,
    });
    let (core, deliveries) = core_remembering(brain, &home);
    install_explorer(&core, &home);
    (errands, core, deliveries, home, echo)
}

fn install_explorer(core: &Core, home: &Path) {
    let dir = home.join("apps/explorer");
    fs::create_dir_all(dir.join("ui")).unwrap();
    fs::write(dir.join("ui/index.html"), "<p>explorer</p>").unwrap();
    let manifest = json!({
        "id": EXPLORER, "version": "0.1.0", "kind": "ui", "entry": "ui/index.html",
        "permissions": [{ "permission": "fs:read", "paths": ["/**"] }],
    });
    fs::write(dir.join("app.json"), manifest.to_string()).unwrap();
    core.install_app(&dir, true);
}

fn say_with(core: &Core, caller: &str, attachments: Value) -> Result<String, String> {
    let params = json!({ "text": "look at this", "attachments": attachments,
        "scope": { "permission": "brain:converse" } });
    call(core, caller, "brain.say", params)
        .map(|said| said["turnId"].as_str().unwrap().to_owned())
        .map_err(|e| format!("{e:?}"))
}

/// Run the turn to its end, answering the mail tool; `during` runs while it waits on the tool.
fn finish(core: &Core, deliveries: &Receiver<Delivery>, turn: &str, during: impl FnOnce()) {
    let mut during = Some(during);
    loop {
        let delivery = deliveries
            .recv_timeout(Duration::from_secs(10))
            .expect("a delivery within 10 s");
        let seen = serde_json::to_value(&delivery.event).unwrap();
        let data = &seen["data"];
        if seen["event"] == "cmd.invoked" {
            if let Some(during) = during.take() {
                during();
            }
            let answer = json!({ "invocationId": data["invocationId"], "result": {} });
            call(core, MAIL, "cmd.answer", answer).unwrap();
        } else if seen["event"] == "brain.turn"
            && data["turnId"] == turn
            && matches!(data["kind"].as_str(), Some("completed" | "error"))
        {
            assert_eq!(data["kind"], "completed", "{data}");
            return;
        }
    }
}

/// The parts of the turn's first message, after the line.
fn sent(errands: &Errands) -> Vec<ContentPart> {
    let asked = errands.asked.lock().unwrap();
    let parts = &asked[0].message.content;
    let at = parts
        .iter()
        .position(|p| p.as_text() == Some("look at this"))
        .expect("the line");
    parts[at + 1..].to_vec()
}

fn texts(parts: &[ContentPart]) -> Vec<&str> {
    parts.iter().filter_map(ContentPart::as_text).collect()
}

fn explorer_reads(core: &Core) -> Vec<Value> {
    grant(core, "desk", json!({ "permission": "perm:manage" }));
    let params = json!({ "caller": EXPLORER, "scope": { "permission": "perm:manage" } });
    let listed = call(core, "desk", "perm.list", params).unwrap();
    listed["grants"]
        .as_array()
        .unwrap()
        .iter()
        .filter(|g| g["grant"]["permission"]["permission"] == "fs:read")
        .map(|g| g["grant"]["permission"]["paths"].clone())
        .filter(|paths| paths != &json!(["/**"]))
        .collect()
}

#[test]
fn a_text_file_goes_as_an_excerpt_with_its_path() {
    let (errands, core, deliveries, home, _echo) = desk("attach-text", true);
    let long: String = (1..=2_000).map(|n| format!("line {n}\n")).collect();
    fs::write(home.join("Documents/long.txt"), &long).unwrap();
    let attached = json!([{ "path": "~/Documents/hello.md" }, { "path": "~/Documents/long.txt" }]);
    let turn = say_with(&core, "desk", attached).unwrap();
    finish(&core, &deliveries, &turn, || {});
    let parts = sent(&errands);
    let said = texts(&parts);
    assert_eq!(said.len(), 2, "{said:?}");
    assert!(said[0].contains("~/Documents/hello.md") && said[0].contains("# Hello"));
    assert!(said[1].contains("~/Documents/long.txt"), "{}", said[1]);
    assert!(said[1].contains("line 1\n") && !said[1].contains("line 2000"));
    assert!(said[1].contains("more bytes not shown") && said[1].contains("endue.explorer.read"));
    let excerpt = said[1].split_once(":]\n").unwrap().1;
    let shown = excerpt.split("\n[").next().unwrap();
    assert!(shown.ends_with('\n'), "cut on a line: {shown:?}");
    assert!(shown.chars().count() <= 4_000);
}

#[test]
fn a_pasted_image_goes_as_an_image_part() {
    let picture = json!([{ "name": "pasted.png", "mediaType": "image/png", "data": PNG }]);
    let (errands, core, deliveries, _home, _echo) = desk("attach-image", true);
    let turn = say_with(&core, "desk", picture.clone()).unwrap();
    finish(&core, &deliveries, &turn, || {});
    let parts = sent(&errands);
    let image = parts
        .iter()
        .find_map(ContentPart::as_image)
        .expect("an image part");
    assert_eq!(
        (image.media_type.as_str(), image.data.as_str()),
        ("image/png", PNG)
    );
    assert!(texts(&parts)[0].contains("pasted.png"));

    let (errands, core, deliveries, _home, _echo) = desk("attach-image-blind", false);
    let turn = say_with(&core, "desk", picture).unwrap();
    finish(&core, &deliveries, &turn, || {});
    let parts = sent(&errands);
    assert!(parts.iter().all(|p| p.as_image().is_none()));
    let line = texts(&parts)[0];
    assert!(
        line.contains("left out") && line.contains("cannot see"),
        "{line}"
    );
}

#[test]
fn another_type_goes_as_name_type_and_size() {
    let (errands, core, deliveries, home, _echo) = desk("attach-other", true);
    fs::write(home.join("Documents/report.pdf"), [37u8, 80, 68, 70, 0, 1]).unwrap();
    let turn = say_with(&core, "desk", json!([{ "path": "~/Documents/report.pdf" }])).unwrap();
    finish(&core, &deliveries, &turn, || {});
    let said = sent(&errands);
    let line = texts(&said)[0];
    for word in [
        "~/Documents/report.pdf",
        "application/pdf",
        "6 bytes",
        "desk.files.open",
    ] {
        assert!(line.contains(word), "{word}: {line}");
    }
}

#[test]
fn attaching_grants_a_read_of_exactly_those_files_for_the_turn() {
    let (_errands, core, deliveries, _home, _echo) = desk("attach-grant", true);
    assert!(explorer_reads(&core).is_empty());
    let turn = say_with(&core, "desk", json!([{ "path": "~/Documents/hello.md" }])).unwrap();
    let mut during = Vec::new();
    finish(&core, &deliveries, &turn, || during = explorer_reads(&core));
    assert_eq!(during, [json!(["~/Documents/hello.md"])]);
    // The turn ended: the read went with it.
    let until = std::time::Instant::now() + Duration::from_secs(5);
    while !explorer_reads(&core).is_empty() && std::time::Instant::now() < until {
        std::thread::sleep(Duration::from_millis(20));
    }
    assert!(
        explorer_reads(&core).is_empty(),
        "{:?}",
        explorer_reads(&core)
    );
}

#[test]
fn an_app_cannot_attach_paths() {
    let (_errands, core, _deliveries, home, _echo) = desk("attach-app", true);
    let app = "example.talker";
    let dir = home.join("apps/talker");
    fs::create_dir_all(dir.join("ui")).unwrap();
    fs::write(dir.join("ui/index.html"), "<p>talker</p>").unwrap();
    let manifest = json!({ "id": app, "version": "0.1.0", "kind": "ui", "entry": "ui/index.html",
        "permissions": [{ "permission": "brain:converse" }] });
    fs::write(dir.join("app.json"), manifest.to_string()).unwrap();
    core.install_app(&dir, false);
    grant(&core, app, json!({ "permission": "brain:converse" }));
    let refused = say_with(&core, app, json!([{ "path": "~/Documents/hello.md" }]));
    let why = refused.unwrap_err();
    assert!(why.contains("only the person attaches files"), "{why}");
    // Bytes it holds itself grant nothing, so they may go.
    let bytes = json!([{ "name": "note.txt", "mediaType": "text/plain", "data": "aGk=" }]);
    let allowed = say_with(&core, app, bytes);
    assert!(allowed.is_ok(), "{allowed:?}");
}

#[test]
fn the_episode_records_the_names_only() {
    let (_errands, core, deliveries, home, _echo) = desk("attach-memory", true);
    fs::write(home.join("Documents/plan.md"), "the secret plan").unwrap();
    let attached = json!([{ "path": "~/Documents/plan.md" },
        { "name": "pasted.png", "mediaType": "image/png", "data": PNG }]);
    let turn = say_with(&core, "desk", attached).unwrap();
    finish(&core, &deliveries, &turn, || {});
    grant(&core, "desk", json!({ "permission": "memory:read" }));
    let params = json!({ "kind": "episode", "scope": { "permission": "memory:read" } });
    let episodes = call(&core, "desk", "memory.list", params).unwrap()["entries"].to_string();
    assert!(
        episodes.contains("plan.md") && episodes.contains("pasted.png"),
        "{episodes}"
    );
    assert!(
        !episodes.contains("secret") && !episodes.contains(PNG),
        "{episodes}"
    );
}

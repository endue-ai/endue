//! A desk on a computer that does what a line asks of it, so that the next of its acts finds it done:
//! Chrome in front and Slack behind it, each with a window, and Safari, Edge and Firefox closed.

use std::sync::Arc;

use desk_computer::Computer;
use desk_computer::apps::App;
use desk_computer::fake::FakeComputer;
use desk_computer::screen::WindowScope;
use desk_core::Core;
use desk_intent::fake::FakeDecisions;
use desk_sys::clipboard::Marks;
use desk_sys::clipboard::fake::FakeClipboard;
use serde_json::{Value, json};

use super::desk::{COMPUTER, Desk, desk_on};
use super::page_desk::{CHROMES, GO, OURS, SAFARI, SLACKS, computer, window};
use super::quick_desk::{SYSTEM, Turn, set_desk};
use super::support::*;

pub struct Rig {
    pub desk: Desk,
    pub clipboard: Arc<FakeClipboard>,
}

impl Rig {
    pub fn new(tag: &str) -> Self {
        Self::before(tag, CHROMES, None)
    }

    /// The person looks at the app `front`; `decisions` answers what the desk does not read.
    pub fn before(tag: &str, front: i32, decisions: Option<Arc<FakeDecisions>>) -> Self {
        let clipboard = Arc::new(FakeClipboard::new());
        let held = Arc::clone(&clipboard);
        let behind = if front == CHROMES { SLACKS } else { CHROMES };
        let tune = |core: Core| core.with_clipboard(held);
        let desk = desk_on(tag, computer(front, behind), decisions, tune);
        desk.computer
            .set_windows(vec![window(1, CHROMES), window(2, SLACKS)]);
        let browser = "endue.browser";
        let apps = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../../apps");
        assert!(
            desk.core
                .install_app(&apps.join("browser"), true)
                .error
                .is_none()
        );
        set_enabled(&desk.core, browser, true);
        let computers = ["do", "keys", "scroll", "window", "quit", "open", "place"];
        let systems = ["bluetooth", "brightness", "focus", "sleep-display"];
        let own = [(browser, GO), ("desk", OURS)].map(|(app, id)| (app, id.to_owned()));
        let all = (computers
            .map(|act| (COMPUTER, format!("{COMPUTER}.{act}")))
            .into_iter())
        .chain(systems.map(|act| (SYSTEM, format!("{SYSTEM}.{act}"))))
        .chain(own);
        for (app, id) in all {
            let command = json!({ "id": id, "title": id });
            call(&desk.core, app, "cmd.register", command).unwrap();
        }
        Self { desk, clipboard }
    }

    pub fn speaks(&self, language: &str) {
        set_desk(&self.desk.core, "language", json!(language));
    }

    /// Say `line`: each command does what it is asked.
    pub fn say(&self, line: &str) -> Turn {
        self.say_but(line, &mut |_, _| None)
    }

    /// As `say`, but where `instead` answers for a command, that is all that comes of it.
    pub fn say_but(
        &self,
        line: &str,
        instead: &mut dyn FnMut(&str, &Value) -> Option<Value>,
    ) -> Turn {
        self.desk.say_to(line, &mut |invoked| {
            let id = invoked["id"].as_str().unwrap();
            instead(short(id), invoked).unwrap_or_else(|| {
                if id.starts_with(COMPUTER) {
                    self.does(short(id), &invoked["args"]);
                }
                json!({ "result": { "outcome": "changed" } })
            })
        })
    }

    /// What the computer app's `command` does on the computer.
    pub fn does(&self, command: &str, args: &Value) {
        let computer = &self.desk.computer;
        let pid = || args["app"].as_str().and_then(|pid| pid.parse().ok());
        match command {
            "open" => {
                let app = self.known(args["app"].as_str().unwrap_or(SAFARI));
                shows(computer, &app);
            }
            "window" if args["act"] == "close" => {
                let mut windows = computer.windows(WindowScope::All).unwrap();
                let own = windows.iter().position(|window| Some(window.pid) == pid());
                windows.remove(own.expect("a window to close"));
                computer.set_windows(windows);
            }
            "quit" => computer.quits(pid().expect("an app to quit")),
            "keys" if args["keys"] != "cmd+v" => self.clipboard.copy("선택한 글", Marks::default()),
            _ => {}
        }
    }

    /// The id of the app `wanted` names or is.
    fn known(&self, wanted: &str) -> String {
        let running = self.desk.computer.running();
        let its = |app: &&App| app.name == wanted;
        let id = running
            .iter()
            .find(its)
            .and_then(|app| app.bundle_id.clone());
        id.unwrap_or_else(|| wanted.to_owned())
    }

    /// Each line of `lines` does all it asks for, with no brain, and she says no more than that it is
    /// done: `line | what ran; and then`.
    pub fn all(&self, said: &str, lines: &str) {
        let mut count = 0;
        for (line, expected) in lines.lines().filter_map(|line| line.split_once(" | ")) {
            let turns = self.desk.turns();
            let turn = self.say(line);
            assert_eq!(ran(&turn), expected.trim(), "{line}: {turn:?}");
            assert_eq!((turn.said.as_str(), turn.completed), (said, true), "{line}");
            assert_eq!(self.desk.turns(), turns, "{line}: no brain");
            steps(&turn);
            count += 1;
        }
        assert!(count > 0, "{lines}");
    }

    /// Each of `lines` is the brain's, and nothing is done for it.
    pub fn brains(&self, lines: &[&str]) {
        for line in lines {
            self.desk.went_to_brain(line);
        }
    }
}

/// The app `id` opens on `computer`: it is in front, with a window.
pub fn shows(computer: &FakeComputer, id: &str) {
    let app = computer.starts(id).expect("an app to open");
    let mut windows = computer.windows(WindowScope::All).unwrap();
    if !windows.iter().any(|window| window.pid == app.pid) {
        windows.push(window(900, app.pid));
        computer.set_windows(windows);
    }
}

/// `endue.system.wifi` is `wifi`.
fn short(command: &str) -> &str {
    command
        .rsplit_once('.')
        .map_or(command, |(_, command)| command)
}

/// What ran for a turn, each command with what it was asked: `window close 501; open Slack`.
pub fn ran(turn: &Turn) -> String {
    let word = |value: &Value| value.as_str().map_or(value.to_string(), str::to_owned);
    let one = |(command, args): &(String, Value)| {
        let args = args.as_object().unwrap().values().map(word);
        let said = [short(command).to_owned()].into_iter().chain(args);
        said.collect::<Vec<_>>().join(" ")
    };
    turn.invoked.iter().map(one).collect::<Vec<_>>().join("; ")
}

/// Every act of `turn` shows as a step of its own, which did what it was for.
fn steps(turn: &Turn) {
    let mut ids = Vec::new();
    for step in turn.tools.chunks(2) {
        assert_eq!(step[0]["callId"], step[1]["callId"], "{turn:?}");
        assert_eq!(step[1]["ok"], true, "{turn:?}");
        ids.push(step[0]["callId"].to_string());
    }
    // The desk's own browser comes up with no step of its own.
    let shown = turn.invoked.iter().filter(|(command, _)| command != OURS);
    assert_eq!(ids.len(), shown.count(), "{turn:?}");
    let all = ids.len();
    ids.sort();
    ids.dedup();
    assert_eq!(ids.len(), all, "{turn:?}");
}

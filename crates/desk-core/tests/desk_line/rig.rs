//! A desk with windows of its own in front of the person as they say a line: its Browser, in use, and
//! its Notes on the first of three desktops, its Terminal on the second. Behind it Chrome runs, and the
//! computer's own Notes, which goes by the same name as the desk's.

use std::path::Path;
use std::sync::Arc;

use desk_intent::Own;
use desk_intent::fake::FakeDecisions;
use serde_json::{Value, json};

use super::desk::{COMPUTER, Desk, desk_on};
use super::page_desk::{CHROMES, OURS, computer, me, running, window as theirs};
use super::quick_desk::{Turn, say_with, set_desk};
use super::support::*;

/// The computer's own Notes.
pub const NOTES: i32 = 503;

pub struct Rig {
    pub desk: Desk,
    /// The desk as the person sees it with a line.
    pub seen: Value,
}

/// The window `id` on the desktop `desktop`, a tab of `app` for each of `titles`, the first one shown.
pub fn window(id: &str, desktop: &str, app: &str, titles: &[&str]) -> Value {
    let pane = |(at, title): (usize, &&str)| {
        json!({ "id": format!("p{}", at + 1), "view": format!("{app}#main"), "app": app,
            "title": title })
    };
    let panes: Vec<Value> = titles.iter().enumerate().map(pane).collect();
    json!({ "id": id, "x": 0, "y": 0, "w": 800, "h": 600, "desktop": desktop, "panes": panes })
}

/// `window` in use, with its first tab shown.
pub fn used(mut window: Value) -> Value {
    window["focused"] = json!(true);
    window["panes"][0]["focused"] = json!(true);
    window
}

/// The desk with `windows`, on the first of three desktops, one of its windows closed lately.
pub fn seen(windows: Vec<Value>) -> Value {
    json!({
        "screen": { "w": 1600, "h": 1000 },
        "windows": windows,
        "desktops": [
            { "id": "d1", "name": "1", "current": true },
            { "id": "d2", "name": "2" },
            { "id": "d3", "name": "3" },
        ],
        "closed": [{ "id": "w9", "x": 0, "y": 0, "w": 800, "h": 600,
            "closedAt": "2026-12-25T00:00:00Z" }],
    })
}

/// The Browser in use and Notes beside it, and the Terminal on the next desktop.
pub fn three() -> Value {
    seen(vec![
        used(window("w1", "d1", "endue.browser", &["환율 계산기"])),
        window("w2", "d1", "endue.notes", &["장보기"]),
        window("w3", "d2", "endue.terminal", &["zsh"]),
    ])
}

impl Rig {
    pub fn new(tag: &str) -> Self {
        Self::before(tag, me(), None)
    }

    /// The person looks at the app `front`; `decisions` answers what the desk does not read.
    pub fn before(tag: &str, front: i32, decisions: Option<Arc<FakeDecisions>>) -> Self {
        let behind = if front == CHROMES { me() } else { CHROMES };
        let computer = computer(front, behind);
        let mut apps = computer.running();
        apps.push(running(front, NOTES, "메모", "com.apple.Notes"));
        let windows = vec![theirs(1, front), theirs(2, behind), theirs(3, NOTES)];
        let computer = computer.with_apps(apps).with_windows(windows);
        let desk = desk_on(tag, computer, decisions, |core| core);
        let apps = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../apps");
        for app in ["browser", "notes", "terminal", "network"] {
            assert!(desk.core.install_app(&apps.join(app), true).error.is_none());
            set_enabled(&desk.core, &format!("endue.{app}"), true);
        }
        let rig = Self {
            desk,
            seen: three(),
        };
        let mut commands: Vec<String> = Own::builtin().into_iter().map(|own| own.command).collect();
        commands.push(OURS.to_owned());
        commands.extend(
            ["do", "keys", "window", "quit", "open"].map(|act| format!("{COMPUTER}.{act}")),
        );
        commands.sort();
        commands.dedup();
        for id in &commands {
            let app = match id.starts_with("desk.") {
                true => "desk",
                false => id.rsplit_once('.').unwrap().0,
            };
            let command = json!({ "id": id, "title": id });
            call(&rig.desk.core, app, "cmd.register", command).unwrap();
        }
        rig
    }

    pub fn speaks(&self, language: &str) {
        set_desk(&self.desk.core, "language", json!(language));
    }

    /// The person's agents, as the desk's command that opens their windows names them.
    pub fn agents(&self, names: &[&str]) {
        let mut agents = json!({ "type": "array", "items": { "type": "string" } });
        if !names.is_empty() {
            agents["items"]["enum"] = json!(names);
        }
        let count = json!({ "type": "integer", "minimum": 1 });
        let takes = json!({ "type": "object", "additionalProperties": false,
            "properties": { "agents": agents, "count": count } });
        let id = "desk.windows.open-agents";
        let command = json!({ "id": id, "title": id, "argsSchema": takes });
        call(&self.desk.core, "desk", "cmd.register", command).unwrap();
    }

    /// Say `line` with the desk as it is seen; `answer` is what a command answers.
    pub fn say(&self, line: &str, answer: &Value) -> Turn {
        let Desk {
            core, deliveries, ..
        } = &self.desk;
        let with = json!({ "desk": self.seen });
        say_with(core, deliveries, line, with, &mut |_| answer.clone())
    }

    /// `line` is the brain's, and nothing is done for it.
    pub fn brains(&self, line: &str) {
        let turns = self.desk.turns();
        let turn = self.say(line, &json!({ "result": { "window": "w1" } }));
        assert_eq!(ran(&turn), "", "{line}: {turn:?}");
        assert!(turn.tools.is_empty() && turn.completed, "{line}: {turn:?}");
        assert_eq!(self.desk.turns(), turns + 1, "{line}: {turn:?}");
    }

    /// Each line of `lines` runs just what it says and she says just that, with no brain:
    /// `line | command {args}; and then | said`.
    pub fn all(&self, lines: &str) {
        self.all_with(lines, &json!({ "result": { "window": "w1" } }));
    }

    /// `all`, `answer` being what each command answers.
    pub fn all_with(&self, lines: &str, answer: &Value) {
        let mut wrong = Vec::new();
        for line in lines.lines().map(str::trim).filter(|line| !line.is_empty()) {
            let [line, expected, said] = line.split(" | ").collect::<Vec<_>>()[..] else {
                panic!("{line}: what is said, what runs and what she says");
            };
            let turns = self.desk.turns();
            let turn = self.say(line, answer);
            let got = (ran(&turn), turn.said.as_str(), self.desk.turns() - turns);
            if got != (expected.to_owned(), said, 0) || !turn.completed {
                wrong.push(format!("{line}: {got:?}"));
            }
        }
        assert!(wrong.is_empty(), "{}", wrong.join("\n"));
    }
}

/// What ran for a turn, each command with what it was asked.
pub fn ran(turn: &Turn) -> String {
    let one = |(command, args): &(String, Value)| match args.as_object() {
        Some(args) if !args.is_empty() => format!("{command} {}", json!(args)),
        _ => command.clone(),
    };
    turn.invoked.iter().map(one).collect::<Vec<_>>().join("; ")
}

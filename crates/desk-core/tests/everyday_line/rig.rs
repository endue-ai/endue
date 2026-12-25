//! The desk of the press tests with every command an everyday act runs, a clipboard, and what the
//! computer and the System app answer.

use std::sync::Arc;

use desk_computer::apps::App;
use desk_computer::fake::FakeComputer;
use desk_computer::screen::{Window, WindowScope};
use desk_computer::{Computer, Rect};
use desk_core::Core;
use desk_intent::fake::FakeDecisions;
use desk_sys::clipboard::fake::FakeClipboard;
use serde_json::{Value, json};

use super::desk::{COMPUTER, Desk, computer, desk_on};
use super::quick_desk::{SYSTEM, Turn};
use super::support::*;

/// More apps: an editor, the Finder, a call, and one that has no connector.
pub const CODE: i32 = 601;
pub const FINDER: i32 = 602;
pub const ZOOM: i32 = 603;
pub const JOT: i32 = 604;
pub const PHOTOS: i32 = 605;
/// Two that people call by another name than their own, one of them by a word that means more.
pub const DISCORD: i32 = 606;
pub const CURSOR: i32 = 607;

pub struct Rig {
    pub desk: Desk,
    pub clipboard: Arc<FakeClipboard>,
}

fn running(pid: i32, name: &str, bundle: &str) -> App {
    App {
        pid,
        name: name.to_owned(),
        bundle_id: Some(bundle.to_owned()),
        path: None,
        active: false,
        hidden: false,
        regular: true,
    }
}

pub fn window(id: u32, pid: i32, on_screen: bool) -> Window {
    Window {
        id,
        pid,
        app: String::new(),
        bundle_id: None,
        title: Some(format!("window {id}")),
        bounds: Rect::new(0.0, 0.0, 900.0, 700.0),
        layer: 0,
        on_screen,
        alpha: 1.0,
    }
}

/// What a command of the computer answers where the screen was looked at after it.
pub fn came(outcome: &str) -> Value {
    json!({ "outcome": outcome })
}

/// The computer of the press tests, with the apps above running too, each with one window.
fn more(computer: FakeComputer) -> FakeComputer {
    let mut apps = computer.running();
    let more = [
        running(CODE, "Code", "com.microsoft.VSCode"),
        running(FINDER, "Finder", "com.apple.finder"),
        running(ZOOM, "zoom.us", "us.zoom.xos"),
        running(JOT, "Jot", "com.example.jot"),
        running(PHOTOS, "사진", "com.apple.Photos"),
        running(DISCORD, "Discord", "com.hnc.Discord"),
        running(CURSOR, "Cursor", "com.todesktop.cursor"),
    ];
    let mut windows = computer.windows(WindowScope::All).unwrap();
    windows.extend(
        (100..)
            .zip(&more)
            .map(|(id, app)| window(id, app.pid, true)),
    );
    apps.extend(more);
    computer.with_apps(apps).with_windows(windows)
}

impl Rig {
    pub fn new(tag: &str, decisions: Option<Arc<FakeDecisions>>) -> Self {
        let clipboard = Arc::new(FakeClipboard::new());
        let held = Arc::clone(&clipboard);
        let tune = |core: Core| core.with_clipboard(held);
        let desk = desk_on(tag, more(computer()), decisions, tune);
        for (app, commands) in [
            (
                COMPUTER,
                &["do", "keys", "scroll", "window", "quit", "open", "place"][..],
            ),
            (
                SYSTEM,
                &[
                    "bluetooth",
                    "brightness",
                    "focus",
                    "play-pause",
                    "next",
                    "previous",
                ][..],
            ),
        ] {
            for command in commands {
                let command = json!({ "id": format!("{app}.{command}"), "title": command });
                call(&desk.core, app, "cmd.register", command).unwrap();
            }
        }
        Self { desk, clipboard }
    }

    /// `line` ran `command` alone with `args`, with no turn of the brain, and she said `said`.
    pub fn does(&self, line: &str, command: &str, args: Value, said: &str) {
        let turns = self.desk.turns();
        let turn = self
            .desk
            .say(line, &json!({ "result": { "outcome": "changed" } }));
        let ran = [(command.to_owned(), args)];
        assert_eq!(turn.invoked, ran, "{line}: {turn:?}");
        assert!(turn.completed && turn.tools.len() == 2, "{line}: {turn:?}");
        assert_eq!(
            (&turn.tools[1]["ok"], turn.said.as_str()),
            (&json!(true), said),
            "{line}"
        );
        assert_eq!(self.desk.turns(), turns, "{line}: no brain");
    }

    /// `line` was the brain's from the start.
    pub fn brains(&self, line: &str) {
        self.desk.went_to_brain(line);
    }

    /// Say `line`; its command answers `result` once `meanwhile` is done.
    pub fn say_as(&self, line: &str, result: Value, meanwhile: impl Fn()) -> Turn {
        self.desk.say_to(line, &mut |_| {
            meanwhile();
            json!({ "result": result.clone() })
        })
    }
}

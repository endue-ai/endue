//! A desk for the tests of web pages and of what a line names (ADR 0987, ADR 0988): with its Browser and
//! Computer, on a computer with Chrome and Slack running, Safari and Edge closed and some apps more.
//! What the desk runs is kept.
#![allow(dead_code)]

use std::path::Path;
use std::sync::Arc;
use std::sync::mpsc::Receiver;

use desk_brain::Brain;
use desk_brain_endue::HttpBrain;
use desk_computer::Rect;
use desk_computer::apps::{App, Installed};
use desk_computer::fake::FakeComputer;
use desk_computer::screen::Window;
use desk_core::{Core, Delivery};
use desk_intent::Decision;
use desk_intent::fake::FakeDecisions;
use serde_json::{Value, json};

use super::common::Echo;
use super::quick_desk::*;
use super::support::*;

pub const OPEN: &str = "endue.computer.open";
pub const OURS: &str = "desk.apps.open";
pub const GO: &str = "endue.browser.go";
pub const CHROME: &str = "com.google.Chrome";
pub const SAFARI: &str = "com.apple.Safari";
pub const EDGE: &str = "com.microsoft.edgemac";
pub const FIREFOX: &str = "org.mozilla.firefox";
pub const SLACK: &str = "com.tinyspeck.slackmacgap";
pub const YOUTUBE: &str = "https://www.youtube.com/";
pub const NAVER: &str = "https://www.naver.com/";

pub fn me() -> i32 {
    i32::try_from(std::process::id()).unwrap()
}

/// A running app, the one of process `front` being in front.
pub fn running(front: i32, pid: i32, name: &str, bundle: &str) -> App {
    App {
        pid,
        name: name.to_owned(),
        bundle_id: Some(bundle.to_owned()),
        path: None,
        active: pid == front,
        hidden: false,
        regular: true,
    }
}

pub fn window(id: u32, pid: i32) -> Window {
    Window {
        id,
        pid,
        app: String::new(),
        bundle_id: None,
        title: None,
        bounds: Rect::new(0.0, 0.0, 900.0, 700.0),
        layer: 0,
        on_screen: true,
        alpha: 1.0,
    }
}

pub const CHROMES: i32 = 501;
pub const SLACKS: i32 = 502;

/// A computer that hands pages to Safari by default, and to Chrome and Edge. Chrome and Slack run, the
/// desk too, and of the four `front` is in front and `behind` is next.
pub fn computer(front: i32, behind: i32) -> FakeComputer {
    let app = |id: &str, name: &str| Installed::new(id, name);
    let apps = vec![
        running(front, me(), "endue", "ai.endue.desk"),
        running(front, CHROMES, "Google Chrome", CHROME),
        running(front, SLACKS, "Slack", SLACK),
    ];
    let closed = vec![
        running(0, 0, "Safari", SAFARI),
        running(0, 0, "Microsoft Edge", EDGE),
        running(0, 0, "Firefox", FIREFOX),
    ];
    let listed = vec![
        app(CHROME, "Google Chrome"),
        app(SAFARI, "Safari"),
        app(EDGE, "Microsoft Edge"),
        app(FIREFOX, "Firefox"),
        app(SLACK, "Slack"),
        app("com.hnc.Discord", "Discord"),
        app("com.example.linear", "Linear"),
        app("com.example.linear.beta", "Linear"),
        app("com.example.things", "Things"),
        app("com.example.things.beta", "Things"),
        app("com.apple.Photos", "Photos").also("사진"),
    ];
    FakeComputer::new()
        .with_apps(apps)
        .with_installed(closed)
        .with_listed(listed)
        .with_browsers(&[SAFARI, CHROME, EDGE, FIREFOX])
        .with_windows(vec![window(1, front), window(2, behind)])
}

pub struct Desk {
    pub core: Arc<Core>,
    pub deliveries: Receiver<Delivery>,
    _echo: Echo,
}

/// A desk with its Browser and Computer, on `computer`, if on any.
pub fn desk_on(tag: &str, computer: Option<FakeComputer>) -> Desk {
    desk_asking(tag, computer, None)
}

/// As `desk_on`, `decisions` being what the decision model says.
pub fn desk_asking(
    tag: &str,
    computer: Option<FakeComputer>,
    decisions: Option<Arc<FakeDecisions>>,
) -> Desk {
    let echo = Echo::start();
    let brain: Arc<dyn Brain> = Arc::new(HttpBrain::new(echo.url()).unwrap());
    let tune = |core: Core| match computer {
        Some(computer) => core.with_computer(Arc::new(computer)),
        None => core,
    };
    let (core, deliveries) = desk_with(&home(tag), brain, decisions, false, tune);
    let apps = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../apps");
    for (app, command) in [("computer", OPEN), ("browser", GO)] {
        assert!(core.install_app(&apps.join(app), true).error.is_none());
        let id = format!("endue.{app}");
        set_enabled(&core, &id, true);
        registers(&core, &id, command);
    }
    registers(&core, "desk", OURS);
    Desk {
        core,
        deliveries,
        _echo: echo,
    }
}

fn registers(core: &Core, app: &str, command: &str) {
    let command = json!({ "id": command, "title": command });
    call(core, app, "cmd.register", command).unwrap();
}

/// The person looks at the app `front` with a decision model that gives `answers`: to each question a
/// choice, and how sure of it the model is.
pub fn deciding(
    tag: &str,
    front: i32,
    answers: &[(&str, &str, f64)],
) -> (Desk, Arc<FakeDecisions>) {
    let decisions = Arc::new(FakeDecisions::answering(Decision::picked(MODEL, answers)));
    let behind = if front == CHROMES { SLACKS } else { CHROMES };
    let computer = computer(front, behind);
    let desk = desk_asking(tag, Some(computer), Some(Arc::clone(&decisions)));
    (desk, decisions)
}

/// The person looks at Chrome.
pub fn in_chrome(tag: &str) -> Desk {
    desk_on(tag, Some(computer(CHROMES, SLACKS)))
}

/// The person looks at Slack, Chrome being behind it.
pub fn in_slack(tag: &str) -> Desk {
    desk_on(tag, Some(computer(SLACKS, CHROMES)))
}

/// The person is at the desk, with the app `behind` next to it.
pub fn at_the_desk(tag: &str, behind: i32) -> Desk {
    desk_on(tag, Some(computer(me(), behind)))
}

/// What hands `url` to a browser of the computer's: the one of an id, or its default one.
pub fn theirs(url: &str, browser: Option<&str>) -> Vec<(String, Value)> {
    let mut args = json!({ "url": url });
    if let Some(browser) = browser {
        args["app"] = json!(browser);
    }
    vec![(OPEN.to_owned(), args)]
}

/// What shows `url` in the desk's own Browser.
pub fn ours(url: &str) -> Vec<(String, Value)> {
    vec![
        (OURS.to_owned(), json!({ "app": "endue.browser" })),
        (GO.to_owned(), json!({ "url": url, "wait": false })),
    ]
}

impl Desk {
    pub fn speaks(&self, language: &str) {
        set_desk(&self.core, "language", json!(language));
    }

    /// `line` ran `commands` and nothing else, without the brain, and she said `said`.
    pub fn runs(&self, line: &str, commands: &[(String, Value)], said: &str) {
        let turn = say(&self.core, &self.deliveries, line, None);
        assert_eq!(turn.invoked, commands, "{line}: {turn:?}");
        assert!(turn.completed, "{line}: {turn:?}");
        assert_eq!(turn.said, said, "{line}");
        // Bringing the desk's browser up is no step of its own.
        assert_eq!(turn.tools.len(), 2, "{line}: {turn:?}");
    }

    pub fn opens(&self, line: &str, commands: &[(String, Value)]) {
        self.runs(line, commands, "열었어요.");
    }

    pub fn brains(&self, line: &str) {
        went_to_brain(&say(&self.core, &self.deliveries, line, None), line);
    }
}

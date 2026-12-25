//! A desk for the tests of a line that only presses something (ADR 0977): the quick desk on a computer
//! with a few apps, whose computer app has its `steps` answered by the test, and a brain that keeps
//! what each turn told it.
#![allow(dead_code)]

use std::path::Path;
use std::sync::Arc;
use std::sync::mpsc::Receiver;

use desk_brain::ContentPart;
use desk_computer::Rect;
use desk_computer::apps::App;
use desk_computer::ax::{Element, Node};
use desk_computer::fake::FakeComputer;
use desk_computer::screen::Window;
use desk_core::{Core, Delivery};
use desk_intent::fake::FakeDecisions;
use serde_json::{Value, json};

use super::common::Echo;
use super::quick_desk::*;
use super::support::*;

pub const COMPUTER: &str = "endue.computer";
pub const STEPS: &str = "endue.computer.steps";
pub const CHROME: i32 = 501;
pub const MAIL: i32 = 502;
pub const SECRETS: i32 = 503;
pub const MUSIC: i32 = 504;
/// What Chrome's page holds, in order: the second one pays.
pub const BUTTONS: [&str; 2] = ["로그인", "결제하기"];

pub struct Desk {
    pub core: Arc<Core>,
    pub deliveries: Receiver<Delivery>,
    pub computer: Arc<FakeComputer>,
    pub brain: Arc<Recording>,
    _echo: Echo,
}

fn app(pid: i32, name: &str, bundle: &str) -> App {
    App {
        pid,
        name: name.to_owned(),
        bundle_id: Some(bundle.to_owned()),
        path: None,
        active: pid == CHROME,
        hidden: false,
        regular: true,
    }
}

/// Chrome in front, on a page with `BUTTONS`; Mail, a password manager, Music and the desk behind it.
pub fn computer() -> FakeComputer {
    let desk = i32::try_from(std::process::id()).unwrap();
    let apps = vec![
        app(CHROME, "Google Chrome", "com.google.Chrome"),
        app(MAIL, "메일", "com.apple.mail"),
        app(SECRETS, "1Password", "com.1password.1password"),
        app(MUSIC, "음악", "com.apple.Music"),
        app(desk, "endue Desk", "ai.endue.desk"),
    ];
    let window = |(id, app): (u32, &App)| Window {
        id,
        pid: app.pid,
        app: app.name.clone(),
        bundle_id: app.bundle_id.clone(),
        title: Some(format!("{} window", app.name)),
        bounds: Rect::new(0.0, 0.0, 1200.0, 800.0),
        layer: 0,
        on_screen: true,
        alpha: 1.0,
    };
    let windows = (1..).zip(&apps).map(window).collect();
    let button = |name: &str| Node::new(Element::new("AXButton").title(name));
    let page = Node::new(Element::new("AXWindow").title("시작 페이지"));
    let page = page.with(BUTTONS.map(button).to_vec());
    let chrome = Node::new(Element::new("AXApplication").title("Google Chrome"));
    FakeComputer::new()
        .with_apps(apps)
        .with_windows(windows)
        .with_tree(CHROME, chrome.with(vec![page]))
}

/// The desk; `decisions` answers what the grammar does not.
pub fn desk(tag: &str, decisions: Option<Arc<FakeDecisions>>) -> Desk {
    tuned(tag, decisions, |core| core)
}

/// As `desk`, with what `tune` gives the core.
pub fn tuned(
    tag: &str,
    decisions: Option<Arc<FakeDecisions>>,
    tune: impl FnOnce(Core) -> Core,
) -> Desk {
    desk_on(tag, computer(), decisions, tune)
}

/// As `tuned`, on `computer`.
pub fn desk_on(
    tag: &str,
    computer: FakeComputer,
    decisions: Option<Arc<FakeDecisions>>,
    tune: impl FnOnce(Core) -> Core,
) -> Desk {
    let echo = Echo::start();
    let computer = Arc::new(computer);
    let brain = Arc::new(Recording::on(&echo));
    let on = Arc::clone(&computer);
    let tune = |core: Core| tune(core.with_computer(on));
    let (core, deliveries) = desk_with(&home(tag), brain.clone(), decisions, false, tune);
    let app = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../apps/computer");
    assert!(core.install_app(&app, true).built_in);
    let desk = Desk {
        core,
        deliveries,
        computer,
        brain,
        _echo: echo,
    };
    desk.turn_on();
    desk
}

impl Desk {
    /// The computer app on, its `steps` registered.
    pub fn turn_on(&self) {
        set_enabled(&self.core, COMPUTER, true);
        let steps = json!({ "id": STEPS, "title": "steps" });
        call(&self.core, COMPUTER, "cmd.register", steps).unwrap();
    }

    /// Say `line`; what is invoked is answered with `answer`.
    pub fn say(&self, line: &str, answer: &Value) -> Turn {
        self.say_to(line, &mut |_| answer.clone())
    }

    pub fn say_to(&self, line: &str, answer: &mut dyn FnMut(&Value) -> Value) -> Turn {
        say_to(&self.core, &self.deliveries, line, None, answer)
    }

    /// How many turns the brain was given.
    pub fn turns(&self) -> usize {
        self.brain.turns.lock().unwrap().len()
    }

    /// The last turn's message: the desk's words, if it had any, the line and what goes with it.
    pub fn told(&self) -> Vec<ContentPart> {
        let turns = self.brain.turns.lock().unwrap();
        let last = turns.last().expect("the brain was asked");
        last.message.content.clone()
    }

    /// The brain took `line`, which the desk said nothing else of, and nothing was tried for it.
    pub fn went_to_brain(&self, line: &str) {
        let turns = self.turns();
        let turn = self.say(line, &made(line, "changed"));
        assert!(
            turn.completed && turn.invoked.is_empty(),
            "{line}: {turn:?}"
        );
        assert!(
            turn.tools.is_empty() && turn.said.contains(line),
            "{line}: {turn:?}"
        );
        assert_eq!(self.turns(), turns + 1, "{line}");
        let told = self.told();
        assert_eq!(told.len(), 1, "{line}: the line alone: {told:?}");
    }
}

/// What the app answers when it pressed what is called `name`, and what came of it.
pub fn made(name: &str, outcome: &str) -> Value {
    let result = json!({ "about": format!("all steps done: pressed Button “{name}”. Google Chrome"),
        "done": [format!("1 pressed Button “{name}”, {outcome}")], "outcome": outcome,
        "app": "Google Chrome (com.google.Chrome)", "elements": ["1 Button “다음”"] });
    json!({ "result": result, "gist": name })
}

/// What it answers when nothing there is called that: the window, as a look shows it.
pub fn missing() -> Value {
    json!({ "result": { "about": "0 of 1 steps done. Google Chrome", "done": [],
        "stopped": { "at": 1, "why": "Nothing here is called that." },
        "app": "Google Chrome (com.google.Chrome)",
        "elements": ["1 Button “로그인”", "2 Button “결제하기”"] } })
}

/// What it answers when it could not press or look.
pub fn failed(why: &str) -> Value {
    json!({ "error": { "code": "failed", "message": why } })
}

/// The one step a press of `name` is, in `app` if the line says one.
pub fn pressing(name: &str, app: Option<&str>) -> Vec<(String, Value)> {
    asked(json!([{ "press": name }]), app)
}

pub fn asked(steps: Value, app: Option<&str>) -> Vec<(String, Value)> {
    let mut args = json!({ "steps": steps });
    if let Some(app) = app {
        args["app"] = json!(app);
    }
    vec![(STEPS.to_owned(), args)]
}

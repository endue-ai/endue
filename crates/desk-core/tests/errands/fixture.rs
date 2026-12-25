//! A desk for one errand: a home of its own in the run's folder with Eris's memory in it, the
//! built-in apps the set names installed from their real manifests with their agent commands
//! registered, the desk's own commands registered as the runtime registers them, the runtime's
//! grants (a line the desk answers itself runs as the person's `cmd.invoke`, ADR 0472), and a system
//! calendar on a fake with its connectors connected (`calendar`). The person
//! says yes to every scope prompt; approval cards are the errand's to answer (run.rs). Every desk
//! has the market as a release desk has it (`market.rs`): an official source that never reaches the
//! network, and the built-in apps it did not install on a shelf an approved install takes from.

use std::cell::{Cell, RefCell};
use std::collections::BTreeMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::mpsc::Receiver;
use std::sync::{Arc, Mutex};
use std::time::Duration;

use desk_brain::Brain;
use desk_core::{BrainOptions, Core, Delivery, Roots};
use desk_intent::{Decide, Thresholds};
use desk_sys::calendar::fake::FakeCalendar;
use desk_sys::calendar::{Calendar, Event};
use serde_json::{Value, json};

use super::desk;
use super::errand::{Errand, Known};
use super::support::{SayYes, call, grant};

#[path = "market.rs"]
pub mod market;

pub struct Fixture {
    pub core: Arc<Core>,
    pub deliveries: Receiver<Delivery>,
    /// Who answers each command: its app, or `desk`; a shelf app's commands are here before
    /// they are registered.
    pub providers: BTreeMap<String, String>,
    /// The built-in apps the desk does not hold, by id, with their folders.
    pub shelf: Mutex<BTreeMap<String, PathBuf>>,
    /// The official source's transport, which refuses every request it is asked.
    pub offline: Arc<market::Offline>,
}

/// The apps the errands name, by id, with their folders under `apps/`.
pub fn apps(errands: &[Errand], known: &BTreeMap<String, Known>) -> BTreeMap<String, PathBuf> {
    let mut apps = BTreeMap::new();
    let mut add = |app: &str| {
        let found = known.values().find(|k| k.provider == app);
        if let Some(dir) = found.and_then(|k| k.dir.clone()) {
            apps.insert(app.to_owned(), dir);
        }
    };
    for errand in errands {
        for id in errand.commands() {
            if let Some(command) = known.get(id) {
                add(&command.provider);
            }
        }
        for app in &errand.desk.windows {
            add(app);
        }
    }
    apps
}

thread_local! {
    /// The decision model the desks this thread makes ask, as a signed-in desk on endue AI's brain
    /// would (ADR 0801); none unless a test sets it.
    pub static DECIDING: RefCell<Option<(Arc<dyn Decide>, Thresholds)>> = const { RefCell::new(None) };
    /// The desks ask it while another brain answers, the person letting them (ADR 0805).
    pub static BESIDE: Cell<bool> = const { Cell::new(false) };
}

/// A core on `brain` whose home is `home`, with `apps` installed as built-ins.
pub fn desk(brain: Arc<dyn Brain>, home: &Path, apps: &BTreeMap<String, PathBuf>) -> Fixture {
    fs::create_dir_all(home).expect("the errand's home");
    let options = BrainOptions {
        retry: Duration::from_millis(50),
        ..BrainOptions::default()
    };
    let roots = Roots {
        home: home.to_path_buf(),
    };
    let core = Core::new(roots)
        .with_prompter(SayYes)
        .with_memory_dir(home.join("data/memory"))
        .with_calendar(Arc::new(calendar()))
        .with_brain(brain, options);
    let (core, offline) = market::source(core);
    let beside = BESIDE.with(Cell::get);
    let core = match DECIDING.with(|deciding| deciding.borrow().clone()) {
        Some((decide, thresholds)) if beside => core.with_decisions_beside(decide, thresholds),
        Some((decide, thresholds)) => core.with_decisions(decide, thresholds),
        None => core,
    };
    let core = Arc::new(core);
    core.route_tools();
    if beside {
        let on = json!({ "key": "brain.endue-decisions", "value": true });
        call(&core, "desk", "settings.set", on).expect("the person lets it be asked");
    }
    core.start_connectors();
    for permission in [
        "brain:converse",
        "memory:read",
        "memory:write",
        "perm:manage",
        "app:manage",
        "connector:manage",
    ] {
        grant(&core, "desk", json!({ "permission": permission }));
    }
    // As desk-boot's grant_runtime: keys and the quick path run commands for the person.
    let invoke = json!({ "permission": "cmd:invoke", "ids": ["*"] });
    grant(&core, "desk", invoke);
    for connector in ["desk.calendar", "desk.reminders"] {
        let params =
            json!({ "connector": connector, "scope": { "permission": "connector:manage" } });
        call(&core, "desk", "connector.connect", params).expect("the system calendar connects");
    }
    let mut providers = BTreeMap::new();
    for (app, dir) in apps {
        for (id, _) in turn_on(&core, app, dir) {
            providers.insert(id, app.clone());
        }
    }
    let shelf = market::shelf(apps);
    for (app, dir) in &shelf {
        for (id, _) in agent_commands(dir) {
            providers.insert(id, app.clone());
        }
    }
    for command in desk::commands() {
        let params = json!({ "id": command.id, "title": command.id, "agent": true,
            "keywords": command.keywords(),
            "description": command.description, "argsSchema": command.args,
            "readOnly": command.read_only, "irreversible": command.irreversible });
        call(&core, "desk", "cmd.register", params)
            .unwrap_or_else(|e| panic!("the desk registers {}: {}", command.id, e.message));
        providers.insert(command.id.to_owned(), "desk".to_owned());
    }
    let deliveries = core.events().subscribe_addressed();
    Fixture {
        core,
        deliveries,
        providers,
        shelf: Mutex::new(shelf),
        offline,
    }
}

/// Install the built-in app `app` from `dir`, turn it on and register its agent commands as it;
/// the commands, with their titles.
fn turn_on(core: &Core, app: &str, dir: &Path) -> Vec<(String, String)> {
    core.install_app(dir, true);
    let enable = json!({ "app": app, "enabled": true, "scope": { "permission": "app:manage" } });
    call(core, "desk", "app.setEnabled", enable).expect("a built-in turns on");
    let commands = agent_commands(dir);
    for (id, title) in &commands {
        let params = json!({ "id": id, "title": title });
        call(core, app, "cmd.register", params)
            .unwrap_or_else(|e| panic!("{app} registers {id}: {}", e.message));
    }
    commands
}

/// The person's system calendar: Work in iCloud with a design review at three tomorrow (the day the
/// errands' brain takes as tomorrow, 2026-12-10, in Seoul), and the Home list.
fn calendar() -> FakeCalendar {
    let calendar = |id: &str, title: &str| Calendar {
        id: id.to_owned(),
        title: title.to_owned(),
        color: None,
    };
    let review = Event {
        id: "ev-review".to_owned(),
        calendar: "cal-work".to_owned(),
        title: "Design review".to_owned(),
        start: "2026-12-10T15:00:00+09:00".to_owned(),
        end: "2026-12-10T16:00:00+09:00".to_owned(),
        all_day: false,
        location: None,
        recurrence: None,
        attendees: Vec::new(),
    };
    FakeCalendar::new()
        .with_calendars(vec![
            calendar("cal-work", "Work"),
            calendar("list-home", "Home"),
        ])
        .with_accounts(&[("cal-work", "iCloud"), ("list-home", "iCloud")])
        .with_events(vec![review])
}

/// The agent commands an app's manifest declares, with their titles.
fn agent_commands(dir: &Path) -> Vec<(String, String)> {
    let text = fs::read_to_string(dir.join("app.json")).expect("app.json");
    let manifest: Value = serde_json::from_str(&text).expect("app.json reads");
    let commands = manifest["contributes"]["commands"].as_array().cloned();
    commands
        .unwrap_or_default()
        .into_iter()
        .filter(|c| c["agent"] == json!(true))
        .map(|c| {
            let id = c["id"].as_str().unwrap_or_default().to_owned();
            let title = c["title"].as_str().unwrap_or(&id).to_owned();
            (id, title)
        })
        .collect()
}

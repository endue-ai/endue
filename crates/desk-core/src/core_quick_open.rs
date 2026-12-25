//! A line that only opens an app does so with no model (ADR 0984): "크롬 열어 줘", "open the Terminal
//! app". What answers to the name is looked for among the apps running, then the desk's own, then those
//! installed and not running, then those the person added to the desk. The person's agents are called by
//! name too, before them or after them (core_quick_agents.rs, ADR 1001). An app named after a thing
//! ("사진", "음악") is meant only where the line cannot ask for the thing; two apps of one name, and a
//! name nothing goes by, are her brain's to ask about. A line that asks for an app in other words
//! ("포토샵이나 좀 켜 볼까") opens it the same way once the decision model says that it does (ADR 0988).

use std::cell::OnceCell;

use desk_computer::apps::{Installed, Launch};
use desk_intent::{OPEN, Pick, Reason, There, Values};
use desk_spoken::{App, Lang, Opening, Opens, opens};
use serde_json::{Map, Value, json};

use crate::core_doing::{Doing, Went};
use crate::core_ours_seen::Windows;
use crate::core_quick_agents::OPEN_AGENTS;
use crate::handler::Core;

/// The command that opens an app of the desk's; the catalogue's row opens one of the computer's.
pub(crate) const OPEN_OURS: &str = "desk.apps.open";

/// Apps named after what a person opens: a photo, a book, a port.
const OPENED: &[&str] = &[
    "com.apple.Photos",
    "com.apple.iBooksX",
    "com.apple.Preview",
    "com.apple.Home",
    "com.apple.apps.launcher",
    "com.apple.screenshot.launcher",
    "endue.archives",
    "endue.data",
    "endue.database",
    "endue.docs",
    "endue.images",
    "endue.ports",
    "endue.projects",
    "endue.sheets",
    "endue.slides",
    "endue.web",
];

/// Apps named after what a person starts or turns on: some music, a routine, the network.
const STARTED: &[&str] = &[
    "com.apple.Music",
    "com.apple.TV",
    "com.apple.podcasts",
    "com.apple.news",
    "com.apple.games",
    "com.apple.Home",
    "com.apple.ScreenSharing",
    "com.apple.TimeMachine",
    "com.apple.shortcuts",
    "com.apple.screenshot.launcher",
    "endue.agents",
    "endue.android-emulator",
    "endue.computer",
    "endue.docker",
    "endue.local-agents",
    "endue.local-models",
    "endue.network",
    "endue.routines",
    "endue.screens",
    "endue.shortcuts",
    "endue.system",
];

fn one_of(apps: &[&str], id: &str) -> bool {
    apps.iter().any(|app| app.eq_ignore_ascii_case(id))
}

/// Whether the app `id` is named after a thing a line may mean instead of it.
pub(crate) fn named_after_a_thing(id: &str) -> bool {
    one_of(OPENED, id) || one_of(STARTED, id)
}

/// Whether what `said` asks for may be the thing the app `id` is named after.
fn a_thing(id: &str, said: &Opens) -> bool {
    let opened = matches!(said.asks, Opening::Opens | Opening::Either) && one_of(OPENED, id);
    let started = matches!(said.asks, Opening::Starts | Opening::Either) && one_of(STARTED, id);
    !said.app && (opened || started)
}

/// More than one app goes by a name.
pub(crate) struct Several;

impl From<Several> for Reason {
    fn from(_: Several) -> Self {
        Self::Ambiguous
    }
}

/// The app of `apps` that goes by `name` and that `said` can mean, if one does.
pub(crate) fn one<'a>(
    apps: &'a [App],
    name: &str,
    said: &Opens,
) -> Result<Option<&'a App>, Several> {
    let mut found = (apps.iter()).filter(|app| app.goes_by(name) && !a_thing(&app.bundle, said));
    let Some(first) = found.next() else {
        return Ok(None);
    };
    match found.all(|app| app.bundle.eq_ignore_ascii_case(&first.bundle)) {
        true => Ok(Some(first)),
        false => Err(Several),
    }
}

/// What a line asks to open.
pub(crate) enum Found {
    /// An app of the computer's, by the name or the id `endue.computer.open` takes.
    Theirs(String),
    /// One of the desk's, by its id.
    Ours(String),
    /// An agent, by its name.
    Agent(String),
}

/// An installed app as a line may call it, unless opening it shows nothing or it has no id a launch
/// takes. An id without a dot reads as a name there, so such an app is told by its name.
fn openable(app: Installed) -> Option<App> {
    let id = &app.bundle_id;
    if app.helper || Launch::BundleId(id.clone()).check().is_err() {
        return None;
    }
    let told = if id.contains('.') {
        id.as_str()
    } else {
        app.name()
    };
    Some(App {
        bundle: told.to_owned(),
        names: app.names,
    })
}

/// What a line may call by name: the apps, running or installed, and the desk's own windows.
pub(crate) struct Openable<'a> {
    core: &'a Core,
    pub(crate) running: &'a [App],
    /// The desk's own windows, where the person is at the desk as they say the line (ADR 0999).
    pub(crate) windows: Option<Windows<'a>>,
    /// Listed once for a line, and only where it needs them.
    installed: OnceCell<Option<Vec<App>>>,
    ours: OnceCell<[Vec<App>; 2]>,
    agents: OnceCell<[Vec<App>; 3]>,
}

impl<'a> Openable<'a> {
    pub(crate) fn new(core: &'a Core, running: &'a [App], windows: Option<Windows<'a>>) -> Self {
        Self {
            core,
            running,
            windows,
            installed: OnceCell::new(),
            ours: OnceCell::new(),
            agents: OnceCell::new(),
        }
    }

    /// The desk's own apps, and those the person added to it.
    pub(crate) fn ours(&self) -> &[Vec<App>; 2] {
        self.ours.get_or_init(|| self.core.apps_ours())
    }

    /// The person's agents, by more or less of their names (`Core::agents_called`).
    pub(crate) fn agents(&self) -> &[Vec<App>; 3] {
        self.agents.get_or_init(|| self.core.agents_called())
    }

    /// The apps of the computer's, running or installed.
    pub(crate) fn of_the_computers(&self) -> impl Iterator<Item = &App> {
        let installed = self.installed().unwrap_or_default();
        self.running.iter().chain(installed)
    }

    /// The installed apps a person opens by name; `None` where the system does not list them.
    pub(crate) fn installed(&self) -> Option<&[App]> {
        let list = || {
            let Ok(computer) = self.core.computer.computer() else {
                return Some(Vec::new());
            };
            let listed = self.core.apps_installed(computer.as_ref()).ok()?;
            Some(listed.into_iter().filter_map(openable).collect())
        };
        self.installed.get_or_init(list).as_deref()
    }

    /// What `line`, in `lang`, may mean of the apps and the sites there are. An app that does not run
    /// and is named after a thing is not told of: the thing may be meant.
    pub(crate) fn there(&self, line: &str, lang: &str) -> There {
        let [own, added] = self.ours();
        let installed = self.installed().unwrap_or_default();
        let closed = own.iter().chain(installed).chain(added);
        let mut closed: Vec<App> = closed.cloned().collect();
        closed.retain(|app| {
            let mut running = self.running.iter();
            !named_after_a_thing(&app.bundle)
                && !running.any(|its| its.bundle.eq_ignore_ascii_case(&app.bundle))
        });
        There::of((line, lang), self.running, &closed)
    }
}

impl Core {
    /// What opens the app that `line`, in `lang`, only asks to open, one of `apps` or the desk's own;
    /// `None` where no one app is meant.
    pub(crate) fn open_pick(&self, line: &str, lang: Lang, apps: &Openable<'_>) -> Option<Pick> {
        let said = opens(line, lang)?;
        self.app_pick(&said, lang, apps).ok().flatten()
    }

    /// What opens the app that goes by a name of `said`, which was said in `lang`.
    fn app_pick(
        &self,
        said: &Opens,
        lang: Lang,
        apps: &Openable<'_>,
    ) -> Result<Option<Pick>, Several> {
        let Some(found) = self.opened(said, apps)? else {
            return Ok(None);
        };
        Ok(self.pick_of(found, lang))
    }

    /// What opens the app, and no thing, that goes by one of `names`, for a line in `lang`.
    pub(crate) fn app_called(
        &self,
        names: &[&str],
        lang: Lang,
        apps: &Openable<'_>,
    ) -> Result<Option<Pick>, Several> {
        let said = Opens {
            names: names.iter().map(|name| (*name).to_owned()).collect(),
            app: true,
            agents: Vec::new(),
            agent: false,
            asks: Opening::Opens,
        };
        self.app_pick(&said, lang, apps)
    }

    /// Open the app that the decision model says the line, in `lang`, asks for: `pick` has it by the name
    /// that `Openable::there` told.
    pub(crate) fn open_told(
        &self,
        doing: &mut Doing<'_>,
        pick: &Pick,
        lang: &str,
        apps: &Openable<'_>,
    ) -> Result<Went, Reason> {
        let name = pick.args.get("app").and_then(Value::as_str);
        let said = Lang::from_code(lang).unwrap_or(Lang::En);
        let pick = self.app_called(name.as_slice(), said, apps)?;
        self.run_pick(doing, &pick.ok_or(Reason::Missing("app"))?, lang)
    }

    /// What opens `found`, for a line in `lang`.
    pub(crate) fn pick_of(&self, found: Found, lang: Lang) -> Option<Pick> {
        let row = self.quick.catalogue().row(OPEN)?;
        let (command, args) = match found {
            Found::Theirs(app) => {
                let app = Values {
                    app: Some(&app),
                    ..Values::default()
                };
                (row.command.as_str(), row.fill(app))
            }
            Found::Ours(id) => {
                let args: Map<String, Value> = Map::from_iter([("app".to_owned(), json!(id))]);
                (OPEN_OURS, args)
            }
            Found::Agent(name) => {
                let args = Map::from_iter([("agents".to_owned(), json!([name]))]);
                (OPEN_AGENTS, args)
            }
        };
        self.command(command)?;
        Some(Pick {
            key: row.key.clone(),
            command: command.to_owned(),
            args,
            said: row.said(lang.code()).to_owned(),
        })
    }

    fn opened(&self, said: &Opens, apps: &Openable<'_>) -> Result<Option<Found>, Several> {
        if let Some(agent) = apps.agent_meant(said)? {
            return Ok(Some(Found::Agent(agent)));
        }
        let [own, added] = apps.ours();
        for name in &said.names {
            if let Some(app) = one(apps.running, name, said)? {
                let name = app.names.first().unwrap_or(&app.bundle);
                return Ok(Some(Found::Theirs(name.clone())));
            }
            if let Some(app) = one(own, name, said)? {
                return Ok(Some(Found::Ours(app.bundle.clone())));
            }
            let installed = apps.installed().unwrap_or_default();
            if let Some(app) = one(installed, name, said)? {
                return Ok(Some(Found::Theirs(app.bundle.clone())));
            }
            if let Some(app) = one(added, name, said)? {
                return Ok(Some(Found::Ours(app.bundle.clone())));
            }
        }
        Ok(None)
    }
}

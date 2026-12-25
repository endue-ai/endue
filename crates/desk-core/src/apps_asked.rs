//! Eris updates and removes apps only for the person's own words (ADR 0929). The first time a turn
//! offers its tools, the desk hears in the person's own words (ADR 0867) one act, update or remove,
//! and the installed market or official apps they name, by a name the app's manifest, the build's
//! catalog or its id gives (never an app built in), or for an update all of them. The runtime's
//! `desk.apps.update` and `desk.apps.remove` are offered only in a turn that asked their act, each
//! with a line naming what was asked. A call of either that the words did not ask is refused before
//! it is invoked; one they asked carries `appsAsked` in its `cmd.invoked` and, below the approval
//! level `every`, waits for no card. The runtime runs neither for an agent without `appsAsked`.

use std::collections::HashMap;
use std::sync::{Mutex, MutexGuard};

use desk_brain::ToolDefinition;
use desk_bridge::{BridgeRequest, CommandInfo, ErrorCode};
use serde_json::{Map, Value, json};

use crate::agent_tools::ERIS;
use crate::agents::agent_of;
use crate::approvals::{Action, Level};
use crate::apps_asked_words::{self as words, Act};
use crate::core_tools::tool_name;
use crate::handler::{Core, error};
use crate::official_tools::{bare, own_words, plain};

pub(crate) const UPDATE: &str = "desk.apps.update";
pub(crate) const REMOVE: &str = "desk.apps.remove";
/// The provider of the runtime's own commands.
const DESK: &str = "desk";

/// What one turn's person asked of their apps: the act, whether all (an update only), and the apps
/// named, each with the name it was named by.
#[derive(Clone, Debug)]
pub(crate) struct Asked {
    act: Act,
    all: bool,
    apps: Vec<(String, String)>,
}

/// Each turn's `Asked`, or none when its words asked nothing, kept until the turn ends.
#[derive(Default)]
pub(crate) struct AppsAsked(Mutex<HashMap<String, Option<Asked>>>);

impl AppsAsked {
    fn kept(&self) -> MutexGuard<'_, HashMap<String, Option<Asked>>> {
        self.0
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
    }

    /// Turn `turn`'s record: none while it was not worked out.
    fn of(&self, turn: &str) -> Option<Option<Asked>> {
        self.kept().get(turn).cloned()
    }

    fn keep(&self, turn: &str, asked: Option<Asked>) {
        self.kept().insert(turn.to_owned(), asked);
    }

    pub(crate) fn ended(&self, turn: &str) {
        self.kept().remove(turn);
    }
}

impl Core {
    /// `tools` as turn `turn` offers them: the runtime's update and remove only in a turn whose
    /// person asked their act, each with the desk's line of what was asked.
    pub(crate) fn with_apps_asked(
        &self,
        turn: &str,
        mut tools: Vec<ToolDefinition>,
    ) -> Vec<ToolDefinition> {
        let asked = self.apps_asked_of(turn);
        for (command, act) in [(UPDATE, Act::Update), (REMOVE, Act::Remove)] {
            let Some(name) = tool_name(command) else {
                continue;
            };
            let this = asked.as_ref().filter(|a| a.act == act);
            let Some(asked) = this.filter(|_| self.runs_manage(command)) else {
                tools.retain(|t| t.name != name);
                continue;
            };
            let at = match tools.iter().position(|t| t.name == name) {
                Some(at) => Some(at),
                None => self.make_room(turn, &mut tools, command),
            };
            if let Some(tool) = at.and_then(|at| tools.get_mut(at)) {
                tool.description.push('\n');
                tool.description.push_str(&line(asked));
            }
        }
        tools
    }

    /// The refusal of `request`, a call of turn `turn`, when it updates or removes apps the person
    /// did not ask for in their own words in this turn; none for any other call.
    pub(crate) fn apps_gate(&self, turn: &str, request: &BridgeRequest) -> Option<(Value, bool)> {
        let BridgeRequest::CmdInvoke(invoke) = request else {
            return None;
        };
        let command = bare(&invoke.params.id).replace('_', ".");
        if ![UPDATE, REMOVE].contains(&command.as_str()) || !self.runs_manage(&command) {
            return None;
        }
        let args = invoke.params.args.as_ref();
        if self.allows(turn, &command, args) {
            return None;
        }
        let what = if command == REMOVE {
            "removal"
        } else {
            "update"
        };
        let app = args.and_then(|a| a.get("app")).and_then(Value::as_str);
        let of = app.map_or_else(
            || " of every app".to_owned(),
            |app| format!(" of {}", plain(app)),
        );
        let why = format!(
            "this {what}{of} is not one the person asked for in their own words in this turn, so it \
             does not run: the person can ask for it naming the app, or do it in Settings › Apps"
        );
        let refused = error(ErrorCode::PermissionDenied, why);
        Some((json!({ "error": refused }), true))
    }

    /// `appsAsked` for the `cmd.invoked` of command `id` that `provider` runs, made for `caller` in
    /// turn `task`: true when the person's words asked it, whatever the approval level, else absent.
    pub(crate) fn apps_asked_mark(
        &self,
        caller: &str,
        id: &str,
        provider: &str,
        args: Option<&Map<String, Value>>,
        task: Option<&str>,
    ) -> Option<bool> {
        (provider == DESK && self.asked_by_words(caller, id, args, task)).then_some(true)
    }

    /// Whether `action`, held for `caller` in turn `task`, updates or removes apps as the person's
    /// own words asked, at a level that lets it run unasked.
    pub(crate) fn apps_asked_pass(
        &self,
        caller: &str,
        action: &Action<'_>,
        task: Option<&str>,
    ) -> bool {
        let Action::Invoke { id, args } = action else {
            return false;
        };
        self.runs_manage(id)
            && self.asked_by_words(caller, id, *args, task)
            && self.approval_level(caller) != Level::Every
    }

    fn asked_by_words(
        &self,
        caller: &str,
        id: &str,
        args: Option<&Map<String, Value>>,
        task: Option<&str>,
    ) -> bool {
        [UPDATE, REMOVE].contains(&id)
            && agent_of(caller) == Some(ERIS)
            && task.is_some_and(|turn| self.allows(turn, id, args))
    }

    /// Whether turn `turn`'s person asked for `command` with `args`: a removal of an app they
    /// named, an update of one they named, or of any (no `app`) when they said all.
    fn allows(&self, turn: &str, command: &str, args: Option<&Map<String, Value>>) -> bool {
        let Some(Some(asked)) = self.official_tools.apps.of(turn) else {
            return false;
        };
        let app = match args.and_then(|a| a.get("app")) {
            None => None,
            Some(Value::String(app)) => Some(bare(app)),
            Some(_) => return false,
        };
        let named = |id: &str| asked.apps.iter().any(|(app, _)| app == id);
        match (command, app.as_deref(), asked.act) {
            (REMOVE, Some(app), Act::Remove) => named(app),
            (UPDATE, None, Act::Update) => asked.all,
            (UPDATE, Some(app), Act::Update) => named(app) || (asked.all && self.manageable(app)),
            _ => false,
        }
    }

    /// What turn `turn`'s person asked of their apps, heard the first time its tools are offered
    /// and kept for the turn: none on a turn the person did not start.
    fn apps_asked_of(&self, turn: &str) -> Option<Asked> {
        if let Some(kept) = self.official_tools.apps.of(turn) {
            return kept;
        }
        let asked = own_words().and_then(|own| self.hear_apps(&own));
        self.official_tools.apps.keep(turn, asked.clone());
        asked
    }

    fn hear_apps(&self, own: &str) -> Option<Asked> {
        let act = words::act(own)?;
        let apps: Vec<(String, String)> = (self.manageable_names().into_iter())
            .filter_map(|(id, names)| {
                let name = names.into_iter().find(|name| words::names(own, name))?;
                Some((id, name))
            })
            .collect();
        let all = act == Act::Update && words::all(own, !apps.is_empty());
        (all || !apps.is_empty()).then_some(Asked { act, all, apps })
    }

    /// The installed apps Eris may update or remove, each with its names: its manifest's, the
    /// catalog's in every language and the last part of its id; a market's or an official app,
    /// never one built in.
    fn manageable_names(&self) -> Vec<(String, Vec<String>)> {
        let catalog = self.official_tools.catalog();
        let apps = self.apps().into_iter();
        apps.filter(|app| self.manageable(&app.id))
            .map(|app| {
                let mut names: Vec<String> = Vec::new();
                names.extend(app.manifest.as_ref().and_then(|m| m.name.clone()));
                if let Some(listed) = catalog.app(&app.id) {
                    names.extend(listed.names().map(str::to_owned));
                }
                let last = app.id.rsplit('.').next().filter(|l| l.chars().count() >= 3);
                names.extend(last.map(str::to_owned));
                names.sort();
                names.dedup();
                (app.id, names)
            })
            .collect()
    }

    /// Whether the desk holds `id` as a market's or an official app, not as one of the installer's
    /// (an official app is `builtIn` too, so that flag does not tell them apart).
    fn manageable(&self, id: &str) -> bool {
        let registry = self.registry();
        registry.get(id).is_some() && !registry.installer_holds(id) && {
            drop(registry);
            self.market_record(id).is_some()
        }
    }

    /// Whether `command` is one of the runtime's agent commands.
    fn runs_manage(&self, command: &str) -> bool {
        self.command(command)
            .is_some_and(|c| c.provider == DESK && c.agent == Some(true))
    }
}

/// Whether `info` is the runtime's update or removal of apps: it runs only as the person's words
/// asked (refused before it is invoked otherwise), so Eris needs no scope prompt for it.
pub(crate) fn is_manage_command(info: &CommandInfo) -> bool {
    info.provider == DESK && [UPDATE, REMOVE].contains(&info.id.as_str())
}

/// The desk's line in a tool of what the person asked.
fn line(asked: &Asked) -> String {
    let named: Vec<String> = (asked.apps.iter())
        .map(|(id, name)| format!("{} ({id})", plain(name)))
        .collect();
    match (asked.act, asked.all) {
        (Act::Update, true) => "The person asked in their own words in this turn to update every \
            app that has an update; leave out \"app\" to update them all."
            .to_owned(),
        (Act::Update, false) => format!(
            "The person asked in their own words in this turn to update: {}. Update only these.",
            named.join(", ")
        ),
        (Act::Remove, _) => format!(
            "The person asked in their own words in this turn to remove: {}. Remove only these; the \
             desk keeps a removed app seven days so the person can undo it.",
            named.join(", ")
        ),
    }
}

//! The person's macOS Shortcuts as commands (ADR 0640). The Shortcuts app (`endue.shortcuts`)
//! keeps the person's choice in its own setting `chosen`: which shortcuts Eris and agents may run,
//! each one's tier and the phrases the person says for it. The core registers
//! `desk.shortcuts.list` and one `desk.shortcuts.run-<id8>` per chosen shortcut under the
//! provider `desk.shortcuts`, and answers them itself on a thread through desk-sys `Shortcuts`.
//! Tier `ask` makes a run irreversible with risk `runs`, so an agent's call waits for the person
//! as their approval level says (ADR 0464); tier `now` runs it with no card. Only the app writes
//! its setting, so no agent changes what it may run. Off macOS there are no shortcuts: the list
//! answers so, naming a local MCP server as the way, and no run command is registered.
//! One may stand in for a control the system offers no way for (ADR 0900): the System app asks the
//! list for the chosen ones and runs it for whoever asked, in the shortcut's own tier.
//! Every run is kept with its `Stop` while it goes on, so "stop everything" ends them all and names
//! them, and none starts while everything is halted (ADR 0642).

use std::collections::{BTreeMap, BTreeSet};
use std::sync::{Arc, Mutex, MutexGuard};

use desk_bridge::{
    CmdAnswerParams, CmdInvokedData, CmdUnregisterParams, CommandFailure, CommandFailureCode,
    CommandInfo, CommandRisk,
};
use desk_sys::ErrorCode;
use desk_sys::shortcuts::{Shortcuts, Stop, is_identifier, not_here};
use serde_json::{Map, Value, json};

use crate::handler::Core;
use crate::shortcut_chosen::{Chosen, Does, Tier, chosen_from};

/// The provider of the commands, answered by the core.
pub(crate) const PROVIDER: &str = "desk.shortcuts";
/// The Shortcuts app, which owns the person's choice.
pub(crate) const APP: &str = "endue.shortcuts";
/// The app's setting that holds the choice.
pub(crate) const CHOSEN: &str = "chosen";
const LIST: &str = "desk.shortcuts.list";
const RUN: &str = "desk.shortcuts.run-";
/// The most text a run takes as input.
const INPUT_MAX: usize = 2000;
/// The answer to a run asked while everything is halted, as `routines.run` answers.
const HELD: &str = "Everything is stopped: resume first, then run the shortcut.";

/// The shortcuts the core runs through, and the run commands registered now.
#[derive(Default)]
pub(crate) struct Seat {
    source: Mutex<Option<Arc<dyn Shortcuts>>>,
    registered: Mutex<BTreeSet<String>>,
    going: Mutex<Going>,
}

/// The runs going on now, in the order they started: each one's shortcut name and its stop.
#[derive(Default)]
struct Going {
    next: u64,
    runs: BTreeMap<u64, (String, Stop)>,
}

/// The command that runs the shortcut with identifier `id`.
pub(crate) fn command_of(id: &str) -> String {
    format!("{RUN}{}", id[..8].to_ascii_lowercase())
}

/// Whether `info` is one of these commands: each waits for its own tier, so Eris needs no scope.
pub(crate) fn is_shortcut_command(info: &CommandInfo) -> bool {
    info.provider == PROVIDER
}

fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(|e| e.into_inner())
}

impl Core {
    /// Run the person's shortcuts through `source` (desk-sys `shortcuts::os()` on macOS, a fake in
    /// tests). Without it, the desk has none.
    pub fn with_shortcuts(self, source: Arc<dyn Shortcuts>) -> Self {
        *lock(&self.shortcuts.source) = Some(source);
        self
    }

    fn shortcut_source(&self) -> Option<Arc<dyn Shortcuts>> {
        lock(&self.shortcuts.source).clone()
    }

    /// The person's choice in force, each shortcut once, with its own command; none off macOS.
    pub(crate) fn chosen_shortcuts(&self) -> Vec<Chosen> {
        if self.shortcut_source().is_none() {
            return Vec::new();
        }
        let value = self.setting_in_force(APP, CHOSEN).unwrap_or(Value::Null);
        chosen_from(&value)
    }

    /// Register the list, and a run command for each chosen shortcut (`start_connectors`).
    pub(crate) fn start_shortcuts(&self) {
        let _ = self.register_info(list_info());
        self.shortcuts_chosen();
    }

    /// The choice changed: register what it holds, update what changed, withdraw what it left.
    pub(crate) fn shortcuts_chosen(&self) {
        let chosen = self.chosen_shortcuts();
        let wanted: BTreeSet<String> = chosen.iter().map(|c| command_of(&c.id)).collect();
        let gone: Vec<String> = {
            let registered = lock(&self.shortcuts.registered);
            registered.difference(&wanted).cloned().collect()
        };
        for id in gone {
            let _ = self.cmd_unregister(PROVIDER, CmdUnregisterParams { id: id.clone() });
            lock(&self.shortcuts.registered).remove(&id);
        }
        for shortcut in &chosen {
            if self.register_info(run_info(shortcut)).is_ok() {
                lock(&self.shortcuts.registered).insert(command_of(&shortcut.id));
            }
        }
    }

    /// Answer one of these commands on a thread of its own. False for any other provider.
    pub(crate) fn invoke_shortcuts(&self, provider: &str, data: &CmdInvokedData) -> bool {
        if provider != PROVIDER {
            return false;
        }
        let Some(core) = self.connectors.me.get().and_then(std::sync::Weak::upgrade) else {
            return false;
        };
        let data = data.clone();
        std::thread::spawn(move || answer(&core, &data));
        true
    }

    /// Every shortcut on this computer, with the person's choice for those chosen. `chosen`: only
    /// those, as the choice names them, with no program run.
    fn list_shortcuts(&self, args: &Map<String, Value>) -> Result<Value, String> {
        let source = self.shortcut_source().ok_or_else(|| not_here().message)?;
        let chosen = self.chosen_shortcuts();
        let shortcuts: Vec<Value> = if args.get("chosen") == Some(&Value::Bool(true)) {
            (chosen.iter().map(|c| listed(&c.id, &c.name, Some(c)))).collect()
        } else {
            let all = source.list().map_err(|e| e.message)?;
            all.iter()
                .map(|s| listed(&s.id, &s.name, chosen.iter().find(|c| c.id == s.id)))
                .collect()
        };
        Ok(json!({ "shortcuts": shortcuts }))
    }

    /// Run the chosen shortcut whose command is `id`, with the args' input.
    fn run_shortcut(&self, id: &str, args: &Map<String, Value>) -> Result<Value, String> {
        let source = self.shortcut_source().ok_or_else(|| not_here().message)?;
        let chosen = self.chosen_shortcuts();
        let shortcut = chosen
            .iter()
            .find(|c| command_of(&c.id) == id && is_identifier(&c.id))
            .ok_or_else(|| format!("{id} runs no shortcut the person chose now"))?;
        let input = args.get("input").and_then(Value::as_str);
        if input.is_some_and(|text| text.chars().count() > INPUT_MAX) {
            return Err(format!(
                "a shortcut takes at most {INPUT_MAX} characters of input"
            ));
        }
        let stop = Stop::new();
        let key = self.shortcut_started(&shortcut.name, &stop);
        // Checked once the run is kept, so a halt either finds it or is found here.
        if self.halted() {
            self.shortcut_ended(key);
            return Err(HELD.to_owned());
        }
        let ran = source.run(&shortcut.id, input, &stop);
        self.shortcut_ended(key);
        let ran = ran.map_err(|e| match e.code {
            ErrorCode::Cancelled => format!(
                "{}: {}, as everything was stopped",
                shortcut.name, e.message
            ),
            _ => e.message,
        })?;
        let mut out = json!({ "shortcut": shortcut.name });
        if let Some(output) = ran.output {
            out["output"] = json!(output);
        }
        Ok(out)
    }
}

impl Core {
    /// End every shortcut run going on (brain.halt): their names, once per run, in the order they
    /// started. Each run answers `cancelled` and leaves the list itself.
    pub(crate) fn stop_shortcuts(&self) -> Vec<String> {
        let going = lock(&self.shortcuts.going);
        going
            .runs
            .values()
            .map(|(name, stop)| {
                stop.raise();
                name.clone()
            })
            .collect()
    }

    fn shortcut_started(&self, name: &str, stop: &Stop) -> u64 {
        let mut going = lock(&self.shortcuts.going);
        going.next += 1;
        let key = going.next;
        going.runs.insert(key, (name.to_owned(), stop.clone()));
        key
    }

    fn shortcut_ended(&self, key: u64) {
        lock(&self.shortcuts.going).runs.remove(&key);
    }
}

/// Run and answer one invocation, as its provider would.
fn answer(core: &Arc<Core>, data: &CmdInvokedData) {
    let args = data.args.clone().unwrap_or_default();
    let done = if data.id == LIST {
        core.list_shortcuts(&args)
    } else if data.id.starts_with(RUN) {
        core.run_shortcut(&data.id, &args)
    } else {
        Err(format!("{PROVIDER} has no command {}", data.id))
    };
    let (result, error) = match done {
        Ok(result) => (Some(result), None),
        Err(message) => {
            let code = CommandFailureCode::Failed;
            (None, Some(CommandFailure { code, message }))
        }
    };
    let params = CmdAnswerParams {
        invocation_id: data.invocation_id.clone(),
        result,
        error,
        focus: None,
        gist: None,
    };
    // Cancelled meanwhile: nobody waits for the answer.
    let _ = core.cmd_answer(PROVIDER, params);
}

/// One shortcut of the list, with what the person chose of it.
fn listed(id: &str, name: &str, chosen: Option<&Chosen>) -> Value {
    let mut out = json!({ "id": id, "name": name });
    if let Some(c) = chosen {
        out["command"] = json!(command_of(&c.id));
        out["tier"] = json!(c.tier.name());
        out["phrases"] = json!(c.phrases);
        if let Some(stands_in) = &c.stands_in {
            out["control"] = json!(stands_in.control);
            out["does"] = json!(stands_in.does.name());
        }
    }
    out
}

fn object(value: Value) -> Option<Map<String, Value>> {
    value.as_object().cloned()
}

fn list_info() -> CommandInfo {
    let text = "List the person's macOS Shortcuts: each one's name, and for those the person lets \
        you run, its command, its tier (now: it runs at once; ask: it waits for the person's yes), \
        the phrases the person says for it and the control of endue.system it stands in for. \
        chosen: only those the person lets you run. Shortcuts reach HomeKit scenes, lights and \
        devices. Reads only.";
    let keywords = [
        "shortcuts",
        "shortcut",
        "homekit",
        "home",
        "scene",
        "lights",
        "devices",
        "단축어",
        "홈",
        "장면",
        "조명",
        "불",
    ];
    CommandInfo {
        id: LIST.to_owned(),
        title: "Shortcuts: List the person's shortcuts".to_owned(),
        description: Some(text.to_owned()),
        keywords: Some(keywords.map(str::to_owned).to_vec()),
        args_schema: object(json!({
            "type": "object", "properties": { "chosen": { "type": "boolean" } },
            "additionalProperties": false
        })),
        when: None,
        provider: PROVIDER.to_owned(),
        undo: None,
        result_schema: None,
        agent: Some(true),
        read_only: Some(true),
        irreversible: None,
        risk: None,
    }
}

/// What the title of a chosen shortcut's command puts before the shortcut's name.
const LEAD: &str = "Shortcut: ";

/// The shortcut the command `info` runs, by its name; `None` for any other command.
pub(crate) fn shortcut_of(info: &CommandInfo) -> Option<&str> {
    let run = info.provider == PROVIDER && info.id.starts_with(RUN);
    info.title.strip_prefix(LEAD).filter(|_| run)
}

fn run_info(shortcut: &Chosen) -> CommandInfo {
    let ask = shortcut.tier == Tier::Ask;
    let waits = if ask {
        " It waits for the person's yes each time."
    } else {
        ""
    };
    let stands_in = shortcut.stands_in.as_ref().map(|stands_in| {
        let does = match stands_in.does {
            Does::On => "it only turns it on",
            Does::Off => "it only turns it off",
            Does::Input => "its input says on, off or a level from 0 to 100",
        };
        format!(
            " It stands in for endue.system.{}, which runs it: {does}.",
            stands_in.control
        )
    });
    let text = format!(
        "Run the person's macOS shortcut \"{}\", which may reach HomeKit scenes, lights and \
         devices or other apps.{waits}{} Answers what it printed, if anything.",
        shortcut.name,
        stands_in.unwrap_or_default()
    );
    let mut keywords = vec![shortcut.name.clone()];
    keywords.extend(shortcut.phrases.iter().cloned());
    keywords.extend(["shortcut", "단축어"].map(str::to_owned));
    CommandInfo {
        id: command_of(&shortcut.id),
        title: format!("{LEAD}{}", shortcut.name),
        description: Some(text),
        keywords: Some(keywords),
        args_schema: object(json!({
            "type": "object",
            "properties": {
                "input": {
                    "type": "string", "maxLength": INPUT_MAX,
                    "description": "Text the shortcut takes as its input, when it takes any."
                }
            },
            "additionalProperties": false
        })),
        when: None,
        provider: PROVIDER.to_owned(),
        undo: None,
        result_schema: object(json!({
            "type": "object",
            "properties": { "shortcut": { "type": "string" }, "output": { "type": "string" } },
            "required": ["shortcut"]
        })),
        agent: Some(true),
        read_only: None,
        irreversible: ask.then_some(true),
        risk: ask.then_some(CommandRisk::Runs),
    }
}

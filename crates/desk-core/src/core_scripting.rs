//! The desk's own scripts for macOS apps as commands (#1497, #1498, ADR 0765). On a Mac the core
//! registers one command per verb of `core_scripting/verbs.rs` (Safari's tabs and pages, Mail's
//! messages and drafts, Notes' notes) and answers it itself, on a thread, through desk-sys
//! `Scripting`: no caller sends script text, only the verb's args, which go to its script as JSON.
//!
//! Before a run the core reads macOS's answer for the verb's app without asking. Granted: it runs.
//! Never asked: the call fails with words that tell Eris to say in one line why the request needs
//! the app and to call again with `allow: true`, which shows macOS's prompt and waits for the
//! person. Denied: the words say where the person allows it. The app not running: the words say it
//! is closed, for a read never opens an app; a write opens it first (`mail_files.rs`). A read is
//! read only, and Eris runs it without a scope prompt; a write (a note, a draft in Mail, a message
//! sent) waits for the person's approval; any other agent needs its `cmd:invoke` scope. Every run is kept with its `Stop`, so
//! "stop everything" ends them, and none starts while everything is halted (ADR 0642). Each answer
//! names where it came from (`from`), so a brain takes it as data (ADR 0440). An app is kept from
//! agents here as its windows are (`core_scripting/browsers.rs`).

#[path = "core_scripting/browsers.rs"]
mod browsers;
#[path = "core_scripting/mail_files.rs"]
mod mail_files;
#[path = "core_scripting/mail_verbs.rs"]
mod mail_verbs;
#[path = "core_scripting/verbs.rs"]
mod verbs;

pub(crate) use verbs::kept_answer;

use std::collections::BTreeMap;
use std::sync::{Arc, Mutex, MutexGuard};

use desk_bridge::{
    CmdAnswerParams, CmdInvokedData, CommandFailure, CommandFailureCode, CommandInfo,
    SystemAccessState,
};
use desk_sys::ErrorCode;
use desk_sys::scripting::{App, Consent, Script, Scripting, Stop};
use serde_json::{Map, Value, json};

use crate::handler::Core;
use browsers::tabs_of;
use verbs::{TABS, VERBS, Verb};

/// The answer to a run asked while everything is halted, as a shortcut's.
const HELD: &str = "Everything is stopped: resume first, then ask again.";

/// The scripts the core runs through, and the runs going on.
#[derive(Default)]
pub(crate) struct Seat {
    source: Mutex<Option<Arc<dyn Scripting>>>,
    going: Mutex<Going>,
}

#[derive(Default)]
struct Going {
    next: u64,
    runs: BTreeMap<u64, Stop>,
}

fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(|e| e.into_inner())
}

/// Whether `info` is one of the verbs: a read runs for Eris with no scope prompt, a write waits for
/// its own approval card.
pub(crate) fn is_script_command(info: &CommandInfo) -> bool {
    VERBS
        .iter()
        .any(|verb| verb.id == info.id && verb.provider() == info.provider)
}

impl Core {
    /// Run the desk's app scripts through `source` (desk-sys `scripting::os()` on macOS, a fake in
    /// tests). Without it, the desk reaches no app this way.
    pub fn with_scripting(self, source: Arc<dyn Scripting>) -> Self {
        *lock(&self.scripting.source) = Some(source);
        self
    }

    pub(crate) fn scripting_source(&self) -> Option<Arc<dyn Scripting>> {
        lock(&self.scripting.source).clone()
    }

    /// Register every verb, once there is a source (`start_connectors`).
    pub(crate) fn start_scripting(&self) {
        if self.scripting_source().is_none() {
            return;
        }
        for verb in VERBS {
            let _ = self.register_info(verb.info());
        }
    }

    /// Answer a verb on a thread of its own. False for any other command.
    pub(crate) fn invoke_scripting(&self, provider: &str, data: &CmdInvokedData) -> bool {
        let Some(verb) = VERBS
            .iter()
            .find(|v| v.id == data.id && v.provider() == provider)
        else {
            return false;
        };
        let Some(core) = self.connectors.me.get().and_then(std::sync::Weak::upgrade) else {
            return false;
        };
        let data = data.clone();
        std::thread::spawn(move || answer(&core, verb, &data));
        true
    }

    /// End every script run going on (brain.halt): how many. Each answers `cancelled`.
    pub(crate) fn stop_scripts(&self) -> usize {
        let going = lock(&self.scripting.going);
        going.runs.values().for_each(Stop::raise);
        going.runs.len()
    }

    /// macOS's answer for Automation as `system.access` reads it: granted once any app is
    /// allowed, denied when one was refused and none allowed, not asked when none was asked, and
    /// unknown while the apps are closed (macOS tells only of a running app) or off macOS.
    pub(crate) fn automation_access(&self) -> SystemAccessState {
        let Some(source) = self.scripting_source() else {
            return SystemAccessState::Unknown;
        };
        let answers: Vec<Consent> = App::ALL
            .iter()
            .filter_map(|app| source.consent(*app, false).ok())
            .collect();
        let any = |c: Consent| answers.contains(&c);
        if any(Consent::Granted) {
            SystemAccessState::Granted
        } else if any(Consent::Denied) {
            SystemAccessState::Denied
        } else if any(Consent::NotAsked) {
            SystemAccessState::NotAsked
        } else {
            SystemAccessState::Unknown
        }
    }

    /// Run `verb` with `args` for `caller`, macOS's answer first.
    fn run_verb(
        &self,
        verb: &Verb,
        args: &Map<String, Value>,
        caller: &str,
    ) -> Result<Value, String> {
        let source = self
            .scripting_source()
            .ok_or("Apps are scripted on macOS only.")?;
        if self.halted() {
            return Err(HELD.to_owned());
        }
        let (script, from) = if verb.id == TABS {
            tabs_of(self.browser(source.as_ref(), args)?)
        } else {
            (verb.script, verb.from)
        };
        let app = script.app;
        self.script_kept_from(caller, app)?;
        let allow = args.get("allow") == Some(&Value::Bool(true));
        let consent = source.consent(app, false).map_err(|e| e.message)?;
        let mut consent = self.opened_for(&script, source.as_ref(), app, consent)?;
        if consent == Consent::NotAsked && allow {
            consent = source.consent(app, true).map_err(|e| e.message)?;
        }
        match consent {
            Consent::Granted => {}
            Consent::NotRunning => return Err(closed(app)),
            Consent::NotAsked => return Err(not_asked(app, verb.id)),
            Consent::Denied => return Err(denied(app)),
        }
        let params = self.script_params(&script, args, caller)?;
        let stop = Stop::new();
        let key = self.script_started(&stop);
        // Checked once the run is kept, so a halt either finds it or is found here.
        if self.halted() {
            self.script_ended(key);
            return Err(HELD.to_owned());
        }
        let ran = source.run(&script, &params, &stop);
        self.script_ended(key);
        let answer = ran.map_err(|e| match e.code {
            ErrorCode::Cancelled => format!("{}, as everything was stopped", e.message),
            ErrorCode::PermissionDenied => denied(app),
            _ => e.message,
        })?;
        Ok(match answer {
            Value::Object(mut answer) => {
                answer.insert("from".to_owned(), json!(from));
                Value::Object(answer)
            }
            other => json!({ "answer": other, "from": from }),
        })
    }

    /// Run one of the desk's scripts for the core's own use (a built-in connector's sync), kept
    /// with its `Stop` as a verb's run is, so "stop everything" ends it; none starts while halted.
    pub(crate) fn run_script(&self, script: &Script, params: &Value) -> Result<Value, String> {
        let source = self
            .scripting_source()
            .ok_or("Apps are scripted on macOS only.")?;
        let stop = Stop::new();
        let key = self.script_started(&stop);
        if self.halted() {
            self.script_ended(key);
            return Err(HELD.to_owned());
        }
        let ran = source.run(script, params, &stop);
        self.script_ended(key);
        ran.map_err(|e| e.message)
    }

    fn script_started(&self, stop: &Stop) -> u64 {
        let mut going = lock(&self.scripting.going);
        going.next += 1;
        let key = going.next;
        going.runs.insert(key, stop.clone());
        key
    }

    fn script_ended(&self, key: u64) {
        lock(&self.scripting.going).runs.remove(&key);
    }
}

fn closed(app: App) -> String {
    let name = app.name();
    format!(
        "{name} is not open, and reading it never opens it. Ask the person to open {name}, or \
         open it with endue.computer.open if they want you to, then ask again."
    )
}

fn not_asked(app: App, id: &str) -> String {
    let name = app.name();
    format!(
        "macOS has not yet asked the person whether endue may use {name}. Tell them in one line \
         why this request needs {name}, then run {id} again with allow: true: macOS then asks \
         them, and the call waits for their answer."
    )
}

fn denied(app: App) -> String {
    let name = app.name();
    format!(
        "The person has not allowed endue to use {name}. Tell them they can allow it in System \
         Settings > Privacy & Security > Automation > endue > {name}, and offer to open that page."
    )
}

/// Run and answer one invocation, as its provider would.
fn answer(core: &Arc<Core>, verb: &Verb, data: &CmdInvokedData) {
    let args = data.args.clone().unwrap_or_default();
    let caller = data.on_behalf_of.as_ref().unwrap_or(&data.caller);
    let writes = verb.info().read_only != Some(true);
    let turn = data.turn.as_deref();
    let step = turn.and_then(|turn| {
        core.script_begins((turn, caller), (verb.id, verb.script.app.bundle()), writes)
    });
    let (result, error) = match core.run_verb(verb, &args, caller) {
        Ok(result) => (Some(result), None),
        Err(message) => {
            let code = CommandFailureCode::Failed;
            (None, Some(CommandFailure { code, message }))
        }
    };
    let failed = error.as_ref().map(|e| e.message.clone());
    let params = CmdAnswerParams {
        invocation_id: data.invocation_id.clone(),
        result,
        error,
        focus: None,
        gist: None,
    };
    // Cancelled meanwhile: nobody waits for the answer.
    let _ = core.cmd_answer(&verb.provider(), params);
    // Once answered, so nobody waits for its pictures.
    if let Some(step) = step {
        core.script_ends(step, failed);
    }
}

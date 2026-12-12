//! How a server starts (ADR 0505): confined to what its caller `mcp:<name>` was granted where the
//! system can confine it, and unconfined when the person allowed that for its program. Where the
//! system cannot confine anything yet, it waits for the person's answer on that card and stays off
//! without it (ADR 0691). What its sandbox refused goes to the `perm` log and to its own log.

use std::path::PathBuf;
use std::sync::{Arc, Mutex};

use desk_confine::{Availability, OnRefusal, availability};
use desk_core::Core;
use serde_json::{Value, json};

use crate::process::{Confine, ServerConfig};

/// How a server is started.
pub(crate) enum Mode {
    /// Boxed: a policy is far larger than the other modes.
    Confined(Box<Confine>),
    /// The person let this program run with their full rights.
    Unconfined,
}

impl Mode {
    pub(crate) fn confine(&self) -> Option<&Confine> {
        match self {
            Self::Confined(confine) => Some(confine.as_ref()),
            Self::Unconfined => None,
        }
    }

    /// For the server's log.
    pub(crate) fn describe(&self) -> &'static str {
        match self {
            Self::Confined(_) => Availability::Seatbelt.describe(),
            Self::Unconfined => "unconfined: you let it run with your full rights",
        }
    }
}

/// The refusals heard while a server starts, newest last, for the words when it cannot.
pub(crate) type Heard = Arc<Mutex<Vec<String>>>;

/// Why a server did not start where this system cannot confine it, for its log and its state.
pub(crate) const NOT_HERE: &str = "this system cannot confine it, and it runs unconfined only when \
    the person allows that on the card \"Run it unconfined?\" (proc:spawn with unconfined)";

/// How `caller` starts `config` now. `log` hears each refusal. Where this system cannot confine,
/// unconfined once the person let it, asked on the card and waited for; none while they have not.
pub(crate) fn mode(
    core: &Arc<Core>,
    caller: &str,
    config: &ServerConfig,
    log: impl Fn(String) + Send + Sync + 'static,
) -> Option<(Mode, Heard)> {
    let heard: Heard = Arc::default();
    if held_unconfined(core, caller, &config.command) {
        return Some((Mode::Unconfined, heard));
    }
    if availability() == Availability::None {
        let why = "this system cannot confine anything yet";
        let reason = unconfined_reason(config, why, &heard);
        return ask_unconfined(core, caller, config, &reason).then_some((Mode::Unconfined, heard));
    }
    let mut policy = core.confinement(caller);
    policy.deny.extend(desk_ipc::data_dir());
    policy.deny.extend(desk_ipc::socket_path());
    let home = std::env::home_dir().unwrap_or_else(|| PathBuf::from("/"));
    let (owner, core) = (caller.to_owned(), Arc::downgrade(core));
    let kept = Arc::clone(&heard);
    let on_refusal: OnRefusal = Arc::new(move |refusal| {
        if let Some(core) = core.upgrade() {
            core.log_confined_refusal(&owner, &refusal);
        }
        let text = refusal.to_string();
        log(format!("refused: {text}"));
        let mut kept = kept.lock().unwrap_or_else(|p| p.into_inner());
        kept.push(text);
        let len = kept.len();
        if len > 5 {
            kept.drain(..len - 5);
        }
    });
    let confine = Confine {
        policy,
        home,
        on_refusal,
    };
    Some((Mode::Confined(Box::new(confine)), heard))
}

/// The scope that lets `command` run unconfined.
pub(crate) fn unconfined_scope(command: &str) -> Value {
    json!({ "permission": "proc:spawn", "commands": [command], "unconfined": true })
}

/// What the card says when a server could not start confined.
pub(crate) fn unconfined_reason(config: &ServerConfig, why: &str, heard: &Heard) -> String {
    let refused = heard.lock().map(|h| h.join(", ")).unwrap_or_default();
    let refused = if refused.is_empty() {
        String::new()
    } else {
        format!(" It was refused: {refused}.")
    };
    format!(
        "The MCP server {} cannot work confined to what it was granted: {why}.{refused} Run it \
         unconfined? It will run with your full rights: every file you can open, every host and \
         your other apps' data, as any program you start yourself.",
        config.name
    )
}

/// Ask the person, on the card that says `reason`, whether `caller` may run `config` unconfined
/// from now on, and wait for the answer.
pub(crate) fn ask_unconfined(
    core: &Core,
    caller: &str,
    config: &ServerConfig,
    reason: &str,
) -> bool {
    let params = json!({ "permission": unconfined_scope(&config.command),
        "reason": reason, "duration": "always" });
    crate::calls::call(core, caller, "perm.request", params)
        .is_ok_and(|answer| answer["granted"] == true)
}

fn held_unconfined(core: &Core, caller: &str, command: &str) -> bool {
    let params = json!({ "permission": unconfined_scope(command) });
    crate::calls::call(core, caller, "perm.query", params).is_ok_and(|answer| {
        answer["grants"]
            .as_array()
            .is_some_and(|grants| !grants.is_empty())
    })
}

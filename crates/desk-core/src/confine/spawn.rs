//! Which proc.spawn runs confined (ADR 0590): a program an agent asked an app to run (the
//! Terminal's `run`, through the invocation it approved) is confined to that agent's grants, and so
//! is a program an agent, an MCP server or a routine spawns itself. What the person runs in a
//! terminal, and what an app runs for itself, is not confined, as before.

use desk_bridge::ProcSpawnParams;
use desk_confine::{Availability, Confine, Decision, availability};

use super::Heard;
use crate::handler::Core;

/// The callers that are confined to their own grants when they spawn.
pub(super) const CONFINED: &[&str] = &["agent:", "mcp:", "routine:"];

impl Core {
    /// How the program `caller` spawns with `params` runs, and for whom: an invocation's agent
    /// when `caller` provides the command it invoked, the caller itself when it is an agent, an
    /// MCP server or a routine; confined unless that one was let run the program unconfined.
    pub fn spawn_confined(&self, caller: &str, params: &ProcSpawnParams) -> Decision {
        let holder = match &params.invocation_id {
            Some(id) => self
                .cmd_agent(caller, id, None)
                .ok()
                .flatten()
                .map(|agent| agent.caller),
            None => CONFINED
                .iter()
                .any(|prefix| caller.starts_with(prefix))
                .then(|| caller.to_owned()),
        };
        match holder {
            None => Decision::Own,
            Some(holder) if self.runs_unconfined(&holder, &params.command) => {
                Decision::Unconfined(holder)
            }
            Some(holder) => Decision::Confined(holder),
        }
    }

    /// The confinement of a spawn, where this system confines and the spawn is to be: its holder,
    /// the holder's grants as policy and what it heard that no grant allows. A local agent program
    /// the Local agents app runs for an agent gets what `agents.ask` gives it, and `params` what
    /// its program needs.
    pub(crate) fn spawn_confinement(
        &self,
        caller: &str,
        params: &mut ProcSpawnParams,
    ) -> Option<(String, Confine, Heard)> {
        if availability() == Availability::None {
            return None;
        }
        let Decision::Confined(holder) = self.spawn_confined(caller, params) else {
            return None;
        };
        if let Some((agent, access)) = self.local_app_spawn(caller, params) {
            let (confine, heard) = self.local_app_confinement(&holder, agent, access, params);
            return Some((holder, confine, heard));
        }
        let core = self.me.get().cloned().unwrap_or_default();
        let policy = self.granted_policy(&holder, core, None);
        let (confine, heard) = self.confine_heard(&holder, policy);
        Some((holder, confine, heard))
    }
}

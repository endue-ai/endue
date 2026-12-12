//! Which proc.spawn runs confined (ADR 0590): a program an agent asked an app to run (the
//! Terminal's `run`, through the invocation it approved) is confined to that agent's grants, and so
//! is a program an agent, an MCP server or a routine spawns itself. What the person runs in a
//! terminal, and what an app runs for itself, is not confined, as before. Where nothing confines
//! (ADR 0691), a program that would run confined starts only once the person let its holder run it
//! unconfined, on the card that asks.

use desk_bridge::{BridgeError, GrantDuration, ProcSpawnParams};
use desk_confine::{Availability, Confine, Decision, availability};

use super::Heard;
use super::holder::unconfined_scope;
use crate::core_perm::Decision as Asked;
use crate::handler::{Core, denied};
use crate::perm::Denied;

/// The callers that are confined to their own grants when they spawn.
pub(super) const CONFINED: &[&str] = &["agent:", "mcp:", "routine:"];

/// A spawn's confinement where it is to be: its holder, the policy and what it heard.
pub(crate) type SpawnConfinement = Option<(String, Confine, Heard)>;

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

    /// The confinement of a spawn that is to be confined: its holder, the holder's grants as
    /// policy and what it heard that no grant allows. A local agent program the Local agents app
    /// runs for an agent gets what `agents.ask` gives it, and `params` what its program needs.
    /// Where this system cannot confine, none, once the person let the holder run the program
    /// unconfined; refused while they have not.
    pub(crate) fn spawn_confinement(
        &self,
        caller: &str,
        params: &mut ProcSpawnParams,
    ) -> Result<SpawnConfinement, BridgeError> {
        let Decision::Confined(holder) = self.spawn_confined(caller, params) else {
            return Ok(None);
        };
        if availability() == Availability::None {
            self.unconfined_here(&holder, &params.command)?;
            return Ok(None);
        }
        if let Some((agent, access)) = self.local_app_spawn(caller, params) {
            let (confine, heard) = self.local_app_confinement(&holder, agent, access, params);
            return Ok(Some((holder, confine, heard)));
        }
        let core = self.me.get().cloned().unwrap_or_default();
        let policy = self.granted_policy(&holder, core, None);
        let (confine, heard) = self.confine_heard(&holder, policy);
        Ok(Some((holder, confine, heard)))
    }

    /// Where this system cannot confine `holder`'s `command`: ask the person, on the card a
    /// program that cannot work confined gets, whether `holder` may run it unconfined from now on.
    /// Refused, with the card named, while they have not.
    pub(crate) fn unconfined_here(&self, holder: &str, command: &str) -> Result<(), BridgeError> {
        let scope = unconfined_scope(command);
        let reason = format!(
            "This system cannot confine {command} to what {holder} was granted. Run it \
             unconfined? It will run with your full rights: every file you can open, every host \
             and your other apps' data, as any program you start yourself."
        );
        if let Asked::Granted(_) = self.ask(holder, &scope, &reason, GrantDuration::Always)? {
            return Ok(());
        }
        Err(denied(Denied {
            permission: scope,
            reason: format!(
                "{command} did not start: this system cannot confine it to what {holder} was \
                 granted, and it runs unconfined only when the person allows that on the card \
                 \"Run it unconfined?\" (proc:spawn with unconfined)"
            ),
        }))
    }
}

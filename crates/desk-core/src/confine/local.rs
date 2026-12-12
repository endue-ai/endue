//! A local agent's work run confined (ADR 0590), when the person turned it on
//! (`endue.local-agents.confined`): its program reads the folder the run works in, and writes it
//! only with agent access, on top of what the program needs to work at all (`local_agents::needs`),
//! and reaches its own hosts and what its holder (`desk.agents.<id>`) was granted, live.

use std::path::{Path, PathBuf};
use std::sync::Arc;

use desk_bridge::{LocalAgentAccess, LocalAgentId};
use desk_confine::{Availability, Confine, Decision, HostCheck, Policy, availability};

use crate::handler::Core;
use crate::local_agents::{Failed, needs};
use crate::paths::host_match;

/// The setting that turns it on, of the Local agents app.
const OWNER: &str = "endue.local-agents";
const CONFINED: &str = "confined";

/// A local run's confinement: the policy with its holder's refusals, and the variables its program
/// gets.
pub(crate) type Confined = (Confine, Vec<(String, String)>);

impl Core {
    /// How `agent`'s work runs run: as before unless the setting confines them, and then confined
    /// unless its holder was let run the program unconfined.
    pub fn local_run_confined(&self, agent: LocalAgentId) -> Decision {
        let on = self
            .setting_in_force(OWNER, CONFINED)
            .and_then(|value| value.as_bool())
            .unwrap_or(false);
        let holder = needs::holder(agent);
        if !on {
            Decision::Own
        } else if self.runs_unconfined(holder, needs::command(agent)) {
            Decision::Unconfined(holder.to_owned())
        } else {
            Decision::Confined(holder.to_owned())
        }
    }

    /// What `agent`'s `program` reaches in a run in `folder` with `access`.
    pub fn local_run_policy(
        &self,
        agent: LocalAgentId,
        program: &Path,
        folder: &Path,
        access: LocalAgentAccess,
    ) -> Policy {
        let Some(agents) = self.local_agents.as_ref() else {
            return Policy::default();
        };
        let path = crate::local_agents::run_path(agents);
        let needs = needs::program(agent, &agents.options, program, path.as_deref());
        let hosts = needs.hosts;
        let own: HostCheck = Arc::new(move |host, port| {
            port == 443 && hosts.iter().any(|pattern| host_match(pattern, host))
        });
        let core = self.me.get().cloned().unwrap_or_default();
        let mut policy = self.granted_policy(needs::holder(agent), core, Some(own));
        let folder = folder.display().to_string();
        match access {
            LocalAgentAccess::Agent => policy.write.push(folder),
            LocalAgentAccess::ReadOnly => policy.read.push(folder),
        }
        policy.read.extend(needs.read);
        policy.write.extend(needs.write);
        policy.keychain = needs.keychain;
        policy
    }

    /// The confinement of a run of `agent`'s `program` in `folder`, reading `images` too, where
    /// this system confines and the setting says so: the policy with the variables its program
    /// gets, and what a failed run does. `args` lose the program's own sandbox, which macOS does
    /// not nest in the desk's.
    pub(crate) fn local_confinement(
        &self,
        agent: LocalAgentId,
        program: &Path,
        folder: &Path,
        access: LocalAgentAccess,
        images: &[PathBuf],
        args: &mut Vec<String>,
    ) -> Option<(Confined, Failed)> {
        if availability() == Availability::None {
            return None;
        }
        let Decision::Confined(holder) = self.local_run_confined(agent) else {
            return None;
        };
        let mut policy = self.local_run_policy(agent, program, folder, access);
        policy
            .read
            .extend(images.iter().map(|p| p.display().to_string()));
        let (confine, heard) = self.confine_heard(&holder, policy);
        let env = needs::env(agent).iter();
        let env = env
            .map(|(k, v)| ((*k).to_owned(), (*v).to_owned()))
            .collect();
        needs::without_own_sandbox(agent, args);
        let core = self.me.get().cloned().unwrap_or_default();
        let failed: Failed = Box::new(move || {
            if let Some(core) = core.upgrade() {
                core.offer_unconfined(&holder, needs::command(agent), &heard);
            }
        });
        Some(((confine, env), failed))
    }
}

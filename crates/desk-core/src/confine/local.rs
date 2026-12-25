//! A local agent's work run confined (ADR 0590). The person's own runs are confined when the person
//! turned it on (`endue.local-agents.confined`): the program reads the folder the run works in, and
//! writes it only with agent access, on top of what the program needs to work at all
//! (`local_agents::needs`), and reaches its own hosts and what its holder (`desk.agents.<id>`) was
//! granted, live. A run an agent, an MCP server or a routine asks for, through `agents.ask` or
//! through the Local agents app's `ask` and `work` (the app passes the invocation to `proc.spawn`),
//! is confined whatever the setting says (ADR 0665): to what its asker and the program's holder
//! were both granted, plus what the program needs, under the asker's name. Where nothing confines,
//! such a run starts only once the person let its asker run the program unconfined (ADR 0691); the
//! person's own runs start as before.

use std::path::{Path, PathBuf};
use std::sync::Arc;

use desk_bridge::{
    BridgeError, ErrorCode, LocalAgentAccess, LocalAgentId, Permission, ProcSpawnParams,
};
use desk_confine::{Availability, Confine, Decision, HostCheck, Policy, availability};

use super::{Heard, spawn::CONFINED};
use crate::handler::{Core, error};
use crate::local_agents::{Failed, needs};
use crate::paths::{host_match, pattern_covers};
use crate::work::repositories::keep_in;

/// The Local agents app, whose setting turns the person's confinement on.
const OWNER: &str = "endue.local-agents";
const CONFINED_SETTING: &str = "confined";
/// The app's command that hands a program a task it may act on.
const WORK: &str = "endue.local-agents.work";
/// The desk's own command that hands a program a task it may act on, continuing a session.
const DESK_WORK: &str = "desk.agents.work";

/// A local run's confinement: the policy with its holder's refusals, and the variables its program
/// gets.
pub(crate) type Confined = (Confine, Vec<(String, String)>);

/// Who an ask by `caller` is confined for whatever the setting says: an agent, an MCP server or a
/// routine. The person and the apps ask for themselves.
pub(crate) fn asker(caller: &str) -> Option<&str> {
    CONFINED
        .iter()
        .any(|prefix| caller.starts_with(prefix))
        .then_some(caller)
}

/// The patterns both lists reach: each of one that a pattern of the other covers. Conservative:
/// where neither covers the other, neither is kept.
fn intersect(one: &[String], other: &[String]) -> Vec<String> {
    let mut both: Vec<String> = Vec::new();
    for (mine, theirs) in [(one, other), (other, one)] {
        for pattern in mine {
            let covered = theirs.iter().any(|t| pattern_covers(t, pattern));
            if covered && !both.contains(pattern) {
                both.push(pattern.clone());
            }
        }
    }
    both
}

impl Core {
    /// How `agent`'s work runs the person starts run: as before unless the setting confines them,
    /// and then confined unless its holder was let run the program unconfined.
    pub fn local_run_confined(&self, agent: LocalAgentId) -> Decision {
        let on = self
            .setting_in_force(OWNER, CONFINED_SETTING)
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

    /// How a run of `agent` that `caller` asked for runs: an agent's, an MCP server's or a
    /// routine's confined to its own grants whatever the setting says, unless the person let that
    /// one run the program unconfined; the person's and an app's as the setting says.
    pub fn local_ask_confined(&self, caller: &str, agent: LocalAgentId) -> Decision {
        match asker(caller) {
            None => self.local_run_confined(agent),
            Some(asker) if self.runs_unconfined(asker, needs::command(agent)) => {
                Decision::Unconfined(asker.to_owned())
            }
            Some(asker) => Decision::Confined(asker.to_owned()),
        }
    }

    /// Who a run of `agents.ask` that names `invocation` is asked for: the agent, MCP server or
    /// routine whose pending invocation of `caller`'s own command it answers (the desk's
    /// `desk.agents.ask`, `desk.agents.dispatch` or `desk.agents.work`), else `caller` itself, when
    /// a person invoked it. Naming one only narrows what runs, but access `agent` is taken only for
    /// `desk.agents.work`, which the person approved; one not pending, or another provider's, is
    /// invalid.
    pub(crate) fn local_ask_holder(
        &self,
        caller: &str,
        invocation: &str,
        access: LocalAgentAccess,
    ) -> Result<String, BridgeError> {
        self.cmd_agent(caller, invocation, None)?;
        if access != LocalAgentAccess::ReadOnly
            && self.cmd_agent(caller, invocation, Some(DESK_WORK)).is_err()
        {
            let why = format!("only {DESK_WORK} hands a program work that may change files");
            return Err(error(ErrorCode::PermissionDenied, why));
        }
        Ok(self
            .cmd_holder(caller, invocation)
            .unwrap_or_else(|| caller.to_owned()))
    }

    /// What `agent`'s `program` needs, with the PATH the desk's runs get.
    fn program_needs(&self, agent: LocalAgentId, program: &Path) -> Option<needs::Needs> {
        let agents = self.local_agents.as_ref()?;
        let path = crate::local_agents::run_path(agents);
        Some(needs::program(
            agent,
            &agents.options,
            program,
            path.as_deref(),
        ))
    }

    /// What `agent`'s `program` reaches in a run the person starts in `folder` with `access`.
    pub fn local_run_policy(
        &self,
        agent: LocalAgentId,
        program: &Path,
        folder: &Path,
        access: LocalAgentAccess,
    ) -> Policy {
        let Some(needs) = self.program_needs(agent, program) else {
            return Policy::default();
        };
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
        keep_in(&mut policy, self.home());
        policy.read.extend(needs.read);
        policy.write.extend(needs.write);
        policy.keychain = needs.keychain;
        policy.keep.extend(needs.keep);
        policy
    }

    /// What `agent`'s `program` reaches in a run `asker` asked for with `access`: what `asker` and
    /// the program's holder were both granted (folders as they are now, hosts at each connection),
    /// written only with agent access, and what the program needs. The folder it works in counts
    /// only as far as both were granted it.
    pub fn local_ask_policy(
        &self,
        asker: &str,
        agent: LocalAgentId,
        program: &Path,
        access: LocalAgentAccess,
    ) -> Policy {
        let Some(needs) = self.program_needs(agent, program) else {
            return Policy::default();
        };
        let holder = needs::holder(agent);
        let (read_a, write_a) = self.folder_grants(asker);
        let (read_h, write_h) = self.folder_grants(holder);
        let write = intersect(&write_a, &write_h);
        let mut read = intersect(&read_a, &read_h);
        let written: Vec<String> = write
            .iter()
            .filter(|p| !read.contains(p))
            .cloned()
            .collect();
        read.extend(written);
        let mut policy = Policy {
            read,
            write: match access {
                LocalAgentAccess::Agent => write,
                LocalAgentAccess::ReadOnly => Vec::new(),
            },
            hosts: Some(self.both_reach(asker, holder, needs.hosts)),
            ..Policy::default()
        };
        keep_in(&mut policy, self.home());
        policy.read.extend(needs.read);
        policy.write.extend(needs.write);
        policy.keychain = needs.keychain;
        policy.keep.extend(needs.keep);
        policy
    }

    /// `caller`'s `fs:read` and `fs:write` folders as they are now.
    fn folder_grants(&self, caller: &str) -> (Vec<String>, Vec<String>) {
        let (mut read, mut write) = (Vec::new(), Vec::new());
        for grant in self.permissions().grants(caller) {
            match &grant.permission {
                Permission::FsRead(scope) => read.extend(self.absolute(&scope.paths)),
                Permission::FsWrite(scope) => write.extend(self.absolute(&scope.paths)),
                _ => {}
            }
        }
        (read, write)
    }

    /// A host check that lets the program's `own` hosts through on 443, and a host both `asker`
    /// and `holder` reach, asked at each connection so a revoke of either counts at once.
    fn both_reach(&self, asker: &str, holder: &str, own: &'static [&'static str]) -> HostCheck {
        let core = self.me.get().cloned().unwrap_or_default();
        let (asker, holder) = (asker.to_owned(), holder.to_owned());
        Arc::new(move |host, port| {
            (port == 443 && own.iter().any(|pattern| host_match(pattern, host)))
                || core.upgrade().is_some_and(|core| {
                    core.reaches_host(&asker, host, port) && core.reaches_host(&holder, host, port)
                })
        })
    }

    /// The confinement of a run of `agent`'s `program` in `folder` that `caller` asked for,
    /// reading `images` too, where the run is to be confined: the policy with the variables its
    /// program gets, and what a failed run does. `args` lose the program's own sandbox, which
    /// macOS does not nest in the desk's. Where this system cannot confine, none: an agent's, an
    /// MCP server's or a routine's run once the person let it run the program unconfined, refused
    /// while they have not; the person's own as before.
    #[allow(clippy::too_many_arguments)]
    pub(crate) fn local_confinement(
        &self,
        caller: &str,
        agent: LocalAgentId,
        program: &Path,
        folder: &Path,
        access: LocalAgentAccess,
        images: &[PathBuf],
        args: &mut Vec<String>,
    ) -> Result<Option<(Confined, Failed)>, BridgeError> {
        let Decision::Confined(holder) = self.local_ask_confined(caller, agent) else {
            return Ok(None);
        };
        if availability() == Availability::None {
            if asker(caller).is_some() {
                self.unconfined_here(&holder, needs::command(agent))?;
            }
            return Ok(None);
        }
        let mut policy = match asker(caller) {
            Some(asker) => self.local_ask_policy(asker, agent, program, access),
            None => self.local_run_policy(agent, program, folder, access),
        };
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
        Ok(Some(((confine, env), failed)))
    }

    /// The confinement of a build's run of `agent`'s `program` in `folder` (ADR 0952), whatever the
    /// setting says: it reads and writes that folder alone, past the desk's own folders it lies in,
    /// with what the program needs to run, and reaches its own hosts only. `args` lose the program's
    /// own sandbox. Refusals are logged for `holder`; a build is never offered to run unconfined.
    pub(crate) fn local_build_confinement(
        &self,
        holder: &str,
        agent: LocalAgentId,
        program: &Path,
        folder: &Path,
        args: &mut Vec<String>,
    ) -> Confined {
        let needs = self.program_needs(agent, program);
        let mut policy = Policy {
            inside: vec![folder.to_path_buf()],
            ..Policy::default()
        };
        if let Some(needs) = needs {
            let hosts = needs.hosts;
            policy.hosts = Some(Arc::new(move |host: &str, port: u16| {
                port == 443 && hosts.iter().any(|pattern| host_match(pattern, host))
            }));
            policy.read = needs.read;
            policy.write = needs.write;
            policy.keychain = needs.keychain;
            policy.keep = needs.keep;
        }
        let (confine, _) = self.confine_heard(holder, policy);
        needs::without_own_sandbox(agent, args);
        let env = needs::env(agent).iter();
        let env = env.map(|(k, v)| ((*k).to_owned(), (*v).to_owned()));
        (confine, env.collect())
    }

    /// The program of Claude Code or Codex the Local agents app spawns with `params` for a pending
    /// invocation of its `ask` or `work`, with the access that command runs with.
    pub(crate) fn local_app_spawn(
        &self,
        caller: &str,
        params: &ProcSpawnParams,
    ) -> Option<(LocalAgentId, LocalAgentAccess)> {
        let invocation = params.invocation_id.as_deref()?;
        if !self.local_app_invocation(caller, invocation) {
            return None;
        }
        let name = Path::new(&params.command).file_name()?.to_str()?;
        let agent = [LocalAgentId::Claude, LocalAgentId::Codex]
            .into_iter()
            .find(|agent| needs::command(*agent) == name)?;
        let work = self.cmd_agent(caller, invocation, Some(WORK)).is_ok();
        let access = if work {
            LocalAgentAccess::Agent
        } else {
            LocalAgentAccess::ReadOnly
        };
        Some((agent, access))
    }

    /// Whether `caller` is the built-in Local agents app answering its pending `invocation`: its
    /// spawn names the invocation only so the core confines it to the invoking agent's grants.
    pub(crate) fn local_app_invocation(&self, caller: &str, invocation: &str) -> bool {
        self.trusted_builtin(caller, OWNER) && self.cmd_agent(caller, invocation, None).is_ok()
    }

    /// The confinement of the Local agents app's spawn of `agent`'s program for `holder`, the
    /// agent whose invocation it answers: as `agents.ask` confines it. `params` get the variables
    /// the program needs, and lose the program's own sandbox.
    pub(crate) fn local_app_confinement(
        &self,
        holder: &str,
        agent: LocalAgentId,
        access: LocalAgentAccess,
        params: &mut ProcSpawnParams,
    ) -> (Confine, Heard) {
        let found = self
            .local_agents
            .as_ref()
            .and_then(|agents| crate::local_agents::program_for(agents, agent));
        let program = found.unwrap_or_else(|| PathBuf::from(&params.command));
        let env = params.env.get_or_insert_with(Default::default);
        for (key, value) in needs::env(agent) {
            if *key == desk_env::CODEX_CA_CERTIFICATE.name()
                && (env.contains_key(*key) || env.contains_key(desk_env::SSL_CERT_FILE.name()))
            {
                continue;
            }
            env.insert((*key).to_owned(), (*value).to_owned());
        }
        // The desk's PATH, not the app's, says which folders the program's commands read.
        let policy = self.local_ask_policy(holder, agent, &program, access);
        if let Some(args) = params.args.as_mut() {
            needs::without_own_sandbox(agent, args);
        }
        self.confine_heard(holder, policy)
    }
}

//! Which proc.spawn runs confined (ADR 0590): a program an app runs while serving a command of an
//! agent, an MCP server or a routine (the invocation the app's SDK names, which the core finds
//! pending for that app: the Terminal's `run`, the Local agents app's `ask`, any app's command,
//! ADR 0692) is confined to that caller's grants, or, when the SDK cannot tell which of several
//! calls a spawn serves, to what all of their callers were granted at once; so is a program an
//! agent, an MCP server or a routine spawns itself. What the
//! person runs in a terminal, and what an app runs for itself, is not confined, as before. Where
//! nothing confines (ADR 0691), or where the program works through a service no grant can name
//! (the Docker daemon, ADR 0692), a program that would run confined starts only once the person let
//! its holder run it unconfined, on the card that asks.

use std::path::PathBuf;
use std::sync::Arc;

use desk_bridge::{BridgeError, GrantDuration, ProcSpawnParams};
use desk_confine::{Availability, Confine, Decision, HostCheck, Policy, availability};

use super::Heard;
use super::holder::unconfined_scope;
use crate::core_perm::Decision as Asked;
use crate::handler::{Core, denied};
use crate::paths::pattern_covers;
use crate::perm::Denied;
use crate::work::repositories::keep_in;

/// The callers that are confined to their own grants when they spawn.
pub(super) const CONFINED: &[&str] = &["agent:", "mcp:", "routine:"];

/// The programs that do their work through a service running with more than the person's rights
/// (a container daemon): confined to an agent's grants they cannot reach it, and reaching it is
/// reaching everything. The person is asked before such a program runs for a holder (ADR 0692).
const THROUGH_A_DAEMON: &[&str] = &["docker"];

/// A spawn's confinement where it is to be: its holder, the policy and what it heard.
pub(crate) type SpawnConfinement = Option<(String, Confine, Heard)>;

impl Core {
    /// How the program `caller` spawns with `params` runs, and for whom (`spawn_holders`): confined
    /// unless every one it runs for was let run the program unconfined.
    pub fn spawn_confined(&self, caller: &str, params: &ProcSpawnParams) -> Decision {
        let holders = self.spawn_holders(caller, params);
        match holders.first() {
            None => Decision::Own,
            Some(holder)
                if holders
                    .iter()
                    .all(|h| self.runs_unconfined(h, &params.command)) =>
            {
                Decision::Unconfined(holder.clone())
            }
            Some(holder) => Decision::Confined(holder.clone()),
        }
    }

    /// Everyone whose grants the program `caller` spawns with `params` runs within, the one it is
    /// named for first; none when it runs as the caller's own. A spawn that names an invocation
    /// `caller` provides and that is still pending runs for the agent, MCP server or routine that
    /// called it (the app names it, or its SDK names the one it serves; one not pending names
    /// nobody, and `proc.spawn` refuses it). When the SDK cannot tell which of several calls it
    /// serves, it names the others too (`alsoServing`), and the program runs within all of their
    /// callers' grants at once (ADR 0692). A spawn naming none runs for the caller itself when it is
    /// an agent, an MCP server or a routine.
    pub fn spawn_holders(&self, caller: &str, params: &ProcSpawnParams) -> Vec<String> {
        let Some(id) = &params.invocation_id else {
            return Self::confined_caller([caller]).into_iter().collect();
        };
        let mut holders: Vec<String> = Vec::new();
        let others = params.also_serving.iter().flatten();
        for invocation in std::iter::once(id).chain(others) {
            if let Some(holder) = self.cmd_holder(caller, invocation)
                && !holders.contains(&holder)
            {
                holders.push(holder);
            }
        }
        holders
    }

    /// The first of `callers` that is confined to its own grants: an agent, an MCP server or a
    /// routine.
    pub(crate) fn confined_caller<'a>(
        callers: impl IntoIterator<Item = &'a str>,
    ) -> Option<String> {
        let confined = |caller: &&str| CONFINED.iter().any(|prefix| caller.starts_with(prefix));
        callers.into_iter().find(confined).map(str::to_owned)
    }

    /// The confinement of a spawn that is to be confined: its holder, the policy (the grants of
    /// everyone it runs for, intersected) and what it heard that no grant allows. A local agent
    /// program the Local agents app runs for an agent gets what `agents.ask` gives it, and `params`
    /// what its program needs. Where this system cannot confine, or the program works through a
    /// daemon, none, once the person let each one it runs for run the program unconfined; refused
    /// while they have not.
    pub(crate) fn spawn_confinement(
        &self,
        caller: &str,
        params: &mut ProcSpawnParams,
    ) -> Result<SpawnConfinement, BridgeError> {
        let Decision::Confined(holder) = self.spawn_confined(caller, params) else {
            return Ok(None);
        };
        let holders = self.spawn_holders(caller, params);
        // A daemon's program asks why it is (ADR 0692) wherever it runs: confining it would not
        // keep it in either, so the card says what it reaches, on every system.
        if through_a_daemon(&params.command) {
            for holder in &holders {
                self.daemon_here(holder, &params.command)?;
            }
            return Ok(None);
        }
        if availability() == Availability::None {
            for holder in &holders {
                self.unconfined_here(holder, &params.command)?;
            }
            return Ok(None);
        }
        if let [_] = holders.as_slice()
            && let Some((agent, access)) = self.local_app_spawn(caller, params)
        {
            let (confine, heard) = self.local_app_confinement(&holder, agent, access, params);
            return Ok(Some((holder, confine, heard)));
        }
        let core = self.me.get().cloned().unwrap_or_default();
        let policies = holders
            .iter()
            .map(|h| self.granted_policy(h, core.clone(), None));
        let mut policy = intersection(policies.collect());
        keep_in(&mut policy, self.home());
        let (confine, heard) = self.confine_heard(&holder, policy);
        Ok(Some((holder, confine, heard)))
    }

    /// Where this system cannot confine `holder`'s `command`: ask the person, on the card a
    /// program that cannot work confined gets, whether `holder` may run it unconfined from now on.
    /// Refused, with the card named, while they have not.
    pub(crate) fn unconfined_here(&self, holder: &str, command: &str) -> Result<(), BridgeError> {
        let why = format!("this system cannot confine it to what {holder} was granted");
        let reason = format!("This system cannot confine {command} to what {holder} was granted.");
        self.ask_unconfined(holder, command, &reason, &why)
    }

    /// `command` works through a daemon (ADR 0692): ask the person, on the same card, whether
    /// `holder` may run it unconfined from now on. Refused, with the card named, while they have
    /// not.
    fn daemon_here(&self, holder: &str, command: &str) -> Result<(), BridgeError> {
        let why = format!(
            "it works through a service that acts with more than the rights {holder} was granted"
        );
        let reason = format!(
            "{command} works through a service that acts with your full rights and more (it can \
             start containers that read and change any of your files), which no grant of \
             {holder} can name."
        );
        self.ask_unconfined(holder, command, &reason, &why)
    }

    fn ask_unconfined(
        &self,
        holder: &str,
        command: &str,
        reason: &str,
        why: &str,
    ) -> Result<(), BridgeError> {
        let scope = unconfined_scope(command);
        let reason = format!(
            "{reason} Run it unconfined? It will run with your full rights: every file you can \
             open, every host and your other apps' data, as any program you start yourself."
        );
        if let Asked::Granted(_) = self.ask(holder, &scope, &reason, GrantDuration::Always)? {
            return Ok(());
        }
        Err(denied(Denied {
            permission: scope,
            reason: format!(
                "{command} did not start: {why}, and it runs unconfined only when the person \
                 allows that on the card \"Run it unconfined?\" (proc:spawn with unconfined)"
            ),
        }))
    }
}

/// Whether `command` (a name or a path, `.exe` or not) is one that works through a daemon.
fn through_a_daemon(command: &str) -> bool {
    let name = command.rsplit(['/', '\\']).next().unwrap_or(command);
    let name = name
        .len()
        .checked_sub(4)
        .filter(|cut| name.is_char_boundary(*cut) && name[*cut..].eq_ignore_ascii_case(".exe"))
        .map_or(name, |cut| &name[..cut]);
    THROUGH_A_DAEMON.contains(&name)
}

/// What every one of `policies` allows: a folder pattern one of them names stays when each of them
/// covers it (reading by a read or a write grant, writing by a write grant), and a host when each
/// of them reaches it. Conservative: a pattern no other one covers as a whole is left out.
fn intersection(mut policies: Vec<Policy>) -> Policy {
    if policies.len() < 2 {
        return policies.pop().unwrap_or_default();
    }
    let covered = |pattern: &String, grants: &[&Vec<String>]| {
        grants
            .iter()
            .flat_map(|g| g.iter())
            .any(|grant| pattern_covers(grant, pattern))
    };
    let mut read: Vec<String> = Vec::new();
    let mut write: Vec<String> = Vec::new();
    for policy in &policies {
        for pattern in policy.read.iter().chain(&policy.write) {
            let everywhere = policies
                .iter()
                .all(|p| covered(pattern, &[&p.read, &p.write]));
            if everywhere && !read.contains(pattern) {
                read.push(pattern.clone());
            }
        }
        for pattern in &policy.write {
            let everywhere = policies.iter().all(|p| covered(pattern, &[&p.write]));
            if everywhere && !write.contains(pattern) {
                write.push(pattern.clone());
            }
        }
    }
    read.retain(|pattern| !write.contains(pattern));
    let checks: Option<Vec<HostCheck>> = policies.iter().map(|p| p.hosts.clone()).collect();
    let hosts = checks.map(|checks| -> HostCheck {
        Arc::new(move |host, port| checks.iter().all(|check| check(host, port)))
    });
    // What any of them denies or keeps, all of them do.
    let all = |paths: &mut dyn Iterator<Item = &PathBuf>| -> Vec<PathBuf> {
        let mut out: Vec<PathBuf> = Vec::new();
        for path in paths {
            if !out.contains(path) {
                out.push(path.clone());
            }
        }
        out
    };
    let deny = all(&mut policies.iter().flat_map(|p| &p.deny));
    let keep = all(&mut policies.iter().flat_map(|p| &p.keep));
    Policy {
        read,
        write,
        hosts,
        deny,
        keep,
        ..Policy::default()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn policy(read: &[&str], write: &[&str], hosts: &'static [&str]) -> Policy {
        let owned = |list: &[&str]| list.iter().map(|p| (*p).to_owned()).collect();
        Policy {
            read: owned(read),
            write: owned(write),
            hosts: Some(Arc::new(move |host, _| hosts.contains(&host))),
            ..Policy::default()
        }
    }

    #[test]
    fn the_intersection_keeps_only_what_every_policy_reaches() {
        let one = policy(
            &["/h/Documents/**", "/h/Calendar/**"],
            &["/h/Code/**"],
            &["a", "b"],
        );
        let two = policy(&["/h/Documents/notes/**"], &["/h/Code/app/**"], &["b"]);
        let both = intersection(vec![one, two]);
        assert_eq!(both.read, ["/h/Documents/notes/**"]);
        assert_eq!(both.write, ["/h/Code/app/**"]);
        let hosts = both.hosts.unwrap();
        assert!(hosts("b", 443) && !hosts("a", 443));
    }

    #[test]
    fn writing_needs_a_write_grant_in_every_policy() {
        let one = policy(&[], &["/h/Code/**"], &[]);
        let two = policy(&["/h/Code/**"], &[], &[]);
        let both = intersection(vec![one, two]);
        assert_eq!(both.read, ["/h/Code/**"]);
        assert!(both.write.is_empty());
    }
}

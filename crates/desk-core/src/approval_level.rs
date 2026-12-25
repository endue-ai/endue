//! How often an agent's irreversible call waits for the person (ADR 0464): Eris's approval level,
//! the desk setting `eris.approvals` (`every`, `important`, the default, or `never`), and the
//! `always` grants the person keeps with an `always` answer. Every other agent waits at `every`.
//! A call let through without a card is logged as `allowed` with reason `level`, or as approved
//! `always` under the grant that names it. A brain.run turn may run with nobody there, so neither
//! lets its calls through: they wait for the person (ADR 0664). At `important` a small act on the
//! computer or on a web page, one the desk reads no cost in, runs too (`Asks::Small`, ADR 0974).

use desk_bridge::{ApprovalAnswer, CommandRisk, GrantDuration, Permission};
use serde_json::Value;

use super::{Action, CALL};
use crate::agent_tools::ERIS;
use crate::agents::agent_of;
use crate::handler::Core;
use crate::perm::covers;

/// The desk's setting (owner `desk`) that holds Eris's approval level.
pub(crate) const LEVEL: &str = "eris.approvals";

/// For what a yes to an act on the computer or on a web page stands, when it waits for one.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub(crate) enum Asks {
    /// The desk read what it reaches and found no cost there (ADR 0974): at `important` it does not
    /// wait; otherwise it is asked for as `App`.
    Small,
    /// The app or the site, for the conversation (ADR 0367).
    App,
    /// This one act.
    Each,
}

/// How often an agent's irreversible calls wait for the person.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub(crate) enum Level {
    /// Every irreversible call waits (ADR 0078).
    Every,
    /// What sends, destroys or runs code waits; a change that stays the person's runs, and so does
    /// a small act on the computer or on a web page.
    Important,
    /// Nothing waits.
    Never,
}

impl Level {
    fn of(value: Option<&Value>) -> Self {
        match value.and_then(Value::as_str) {
            Some("every") => Self::Every,
            Some("never") => Self::Never,
            _ => Self::Important,
        }
    }
}

impl Core {
    /// `caller`'s approval level: the person's choice for Eris, `every` for any other agent.
    pub(crate) fn approval_level(&self, caller: &str) -> Level {
        if agent_of(caller) != Some(ERIS) {
            return Level::Every;
        }
        Level::of(self.setting_in_force("desk", LEVEL).as_ref())
    }

    /// Whether the level lets this held call run without a card: at `important`, a command whose
    /// provider says its risk is `local`, a fact to remember (memory keeps versions, ADR 0443) and
    /// a fetch that only reads (GET, HEAD), and an act on the computer or on a web page that is
    /// `Asks::Small`. Writes that keep no history, spawns, the other acts on the computer and on a
    /// page, and commands that send, destroy, run code or name no risk still wait.
    pub(crate) fn level_passes(&self, caller: &str, action: &Action<'_>) -> bool {
        // A restart, shut-down or log-out ends the person's work: no level lets it through (ADR 0470).
        // A command line waits for reasons of its own, the level among them (ADR 0892).
        if action.ends_work() || matches!(action, Action::Line(_)) {
            return false;
        }
        match self.approval_level(caller) {
            Level::Every => false,
            Level::Never => true,
            Level::Important => match action {
                Action::Invoke { id, .. } => self
                    .command(id)
                    .is_some_and(|info| info.risk == Some(CommandRisk::Local)),
                Action::Remember { .. } => true,
                Action::Fetch { method, .. } => {
                    method.eq_ignore_ascii_case("GET") || method.eq_ignore_ascii_case("HEAD")
                }
                Action::Computer { asks, .. } | Action::Web { asks, .. } => *asks == Asks::Small,
                _ => false,
            },
        }
    }

    /// Whether a small act of `caller` in turn `task` runs with no card, so it takes the person's
    /// hands only once they rest (ADR 0784) and never borrows them on one (ADR 0974).
    pub(crate) fn small_runs(&self, caller: &str, task: Option<&str>) -> bool {
        self.approval_level(caller) == Level::Important && !self.is_brain_run(task)
    }

    /// Whether the person's line of `task` asked for this call itself: a clipboard read in a turn
    /// whose line names the clipboard (ADR 0480), at any level.
    fn line_asked(&self, action: &Action<'_>, task: Option<&str>) -> bool {
        matches!(action, Action::Invoke { id, .. } if self.line_asked_for(id, task))
    }

    /// The scope an `always` answer would keep for this call, when it can take one: the act
    /// narrows to it and the agent's allowlist does not cap it.
    pub(crate) fn always_offer(
        &self,
        caller: &str,
        scope: &Permission,
        action: &Action<'_>,
    ) -> Option<Permission> {
        let kept = action.always_scope(scope)?;
        self.capped(caller, &kept).is_none().then_some(kept)
    }

    /// The id of the agent's always grant that names this call exactly, if the person gave one.
    fn always_granted(
        &self,
        caller: &str,
        scope: &Permission,
        action: &Action<'_>,
    ) -> Option<String> {
        let wanted = self.always_offer(caller, scope, action)?;
        self.permissions()
            .grants(caller)
            .into_iter()
            .filter(|grant| grant.duration == GrantDuration::Always && grant.approves == Some(true))
            .find(|grant| names(&grant.permission, &wanted))
            .map(|grant| grant.grant_id)
    }

    /// Keep the always grant an `always` answer gives, marked `approves`: only such a grant stands
    /// for the person's review, never one a prompt made. False when the cap refuses it now.
    pub(crate) fn keep_always(&self, caller: &str, kept: Permission) -> bool {
        if self.capped(caller, &kept).is_some() {
            return false;
        }
        let grant = self.grant_for(caller, kept, GrantDuration::Always);
        self.permissions().mark_approves(&grant.grant_id)
    }

    /// Let a held call through without a card when an always grant names it, the level lets it
    /// run, the person's line asked for it, or it installs an official app (ADR 0901) or updates or
    /// removes apps (ADR 0929) as the person asked in their own words, below the level `every`;
    /// logged either way. A write keeps its own
    /// version, as under a task answer. Never for standing configuration, a call asked every time,
    /// or a brain.run turn's call.
    pub(super) fn pass_unasked(
        &self,
        caller: &str,
        scope: &Permission,
        action: &Action<'_>,
        task: Option<&str>,
    ) -> bool {
        if crate::core_routines_gate::standing(action)
            || action.every_time()
            || self.is_brain_run(task)
        {
            return false;
        }
        if let Some(grant) = self.always_granted(caller, scope, action) {
            let always = Some(ApprovalAnswer::Always);
            self.log_approval(caller, scope, action, &grant, task, always);
        } else if self.level_passes(caller, action)
            || self.line_asked(action, task)
            || self.official_asked(caller, action, task)
            || self.apps_asked_pass(caller, action, task)
        {
            self.log_level(caller, scope, action, task);
        } else {
            return false;
        }
        if matches!(action, Action::Write { .. }) {
            let id = crate::unguessable::id("a", self.next_approval());
            CALL.with(|c| c.borrow_mut().approved = Some(id));
        }
        true
    }
}

/// Whether an always grant names `wanted` itself: a command id or a program by its exact name,
/// never through a wildcard a grant made for something else may hold; any other scope as a grant
/// covers it.
fn names(grant: &Permission, wanted: &Permission) -> bool {
    match (grant, wanted) {
        (Permission::CmdInvoke(held), Permission::CmdInvoke(want)) => {
            !want.ids.is_empty() && want.ids.iter().all(|id| held.ids.contains(id))
        }
        (Permission::ProcSpawn(held), Permission::ProcSpawn(want)) => {
            !want.commands.is_empty() && want.commands.iter().all(|c| held.commands.contains(c))
        }
        (Permission::CmdInvoke(_) | Permission::ProcSpawn(_), _) => false,
        _ => {
            std::mem::discriminant(grant) == std::mem::discriminant(wanted) && covers(grant, wanted)
        }
    }
}

#[cfg(test)]
mod tests {
    use desk_bridge::{CmdInvokePermission, Permission, ProcSpawnPermission};
    use serde_json::json;

    use super::{Level, names};

    fn ids(ids: &[&str]) -> Permission {
        Permission::CmdInvoke(CmdInvokePermission {
            permission: Default::default(),
            ids: ids.iter().map(|id| (*id).to_owned()).collect(),
        })
    }

    fn programs(commands: &[&str]) -> Permission {
        Permission::ProcSpawn(ProcSpawnPermission {
            permission: Default::default(),
            commands: commands.iter().map(|c| (*c).to_owned()).collect(),
            pty: None,
            unconfined: None,
        })
    }

    #[test]
    fn the_level_is_important_unless_the_person_chose_another() {
        assert_eq!(Level::of(None), Level::Important);
        assert_eq!(Level::of(Some(&json!("every"))), Level::Every);
        assert_eq!(Level::of(Some(&json!("never"))), Level::Never);
        assert_eq!(Level::of(Some(&json!("whatever"))), Level::Important);
    }

    #[test]
    fn an_always_grant_names_a_command_or_a_program_exactly() {
        assert!(names(&ids(&["desk.endue.ask"]), &ids(&["desk.endue.ask"])));
        // A wildcard grant made for something else never stands for an always answer.
        assert!(!names(&ids(&["endue.mail.*"]), &ids(&["endue.mail.send"])));
        assert!(!names(&ids(&["endue.mail.send"]), &ids(&[])));
        assert!(names(&programs(&["git", "ls"]), &programs(&["git"])));
        assert!(!names(&programs(&["git"]), &programs(&["rm"])));
        assert!(!names(&programs(&["git"]), &ids(&["git"])));
    }
}

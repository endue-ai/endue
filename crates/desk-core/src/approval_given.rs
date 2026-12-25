//! What a yes stands for later. A `task` answer covers the agent's later calls its scope covers (ADR
//! 0078, ADR 0367). At Eris's level `important` any yes covers more of the same for the rest of the
//! person's one request (ADR 0974): the same kind of cost in the same app or site, or the same
//! command, so ten mails to delete ask once. Never a payment or code, which is another each time, what
//! is asked for every time at every level, a command line or a program (they have rules of their own,
//! ADR 0892), or a plan, which is a yes to its own list (ADR 0885).

use desk_bridge::{ApprovalAction, ApprovalRisk, Permission};

use super::{Action, Approvals};
use crate::approval_provider::TERMINAL_RUN;
use crate::handler::Core;
use crate::perm::scope_allows;

/// A yes to `same` for `caller` in the turn `task`, by the approval it was given on.
pub(super) struct Given {
    caller: String,
    task: String,
    same: Same,
    approval_id: String,
}

/// What two calls share when a yes to one covers the other.
#[derive(Clone, Debug, PartialEq, Eq)]
enum Same {
    /// An act that costs this in an app, or on a site. One that says no cost has an answer for the
    /// app or the site already.
    App(String, ApprovalRisk),
    Site(String, ApprovalRisk),
    Command(String),
}

/// What `action` shares with the ones a yes to it covers; none when it covers itself alone.
fn same(action: &Action<'_>) -> Option<Same> {
    if action.every_time() || action.ends_work() {
        return None;
    }
    match *action {
        Action::Computer {
            method: ApprovalAction::ComputerPlan,
            ..
        }
        | Action::Computer {
            risk: Some(ApprovalRisk::Pay | ApprovalRisk::Run),
            ..
        }
        | Action::Web {
            risk: Some(ApprovalRisk::Pay | ApprovalRisk::Run),
            ..
        } => None,
        Action::Computer {
            app: Some(app),
            risk: Some(risk),
            ..
        } => Some(Same::App(app.to_owned(), risk)),
        Action::Web {
            site,
            risk: Some(risk),
            ..
        } if !site.is_empty() => Some(Same::Site(site.to_owned(), risk)),
        Action::Invoke { id, .. } if id != TERMINAL_RUN => Some(Same::Command(id.to_owned())),
        _ => None,
    }
}

impl Approvals {
    /// The turn `task` ended, and what was said yes and no to in it.
    pub(super) fn end_given(&mut self, task: &str) {
        self.given.retain(|given| given.task != task);
        self.refused.remove(task);
    }

    /// Computer use was stopped: no earlier yes to an act on the computer stands.
    pub(super) fn stop_given(&mut self) {
        self.given
            .retain(|given| !matches!(given.same, Same::App(..)));
    }
}

impl Core {
    /// Whether the person said no to something in the turn `task`, which goes on.
    pub(crate) fn refused_in(&self, task: &str) -> bool {
        self.approvals().refused.contains(task)
    }

    /// Keep the person's yes to `action` under `id` for more of the same in the turn `task`.
    pub(super) fn keep_given(
        &self,
        caller: &str,
        task: Option<&str>,
        action: &Action<'_>,
        id: &str,
    ) {
        if let (Some(task), Some(same), true) = (task, same(action), self.small_runs(caller, task))
        {
            self.approvals().given.push(Given {
                caller: caller.to_owned(),
                task: task.to_owned(),
                same,
                approval_id: id.to_owned(),
            });
        }
    }

    /// The approval of an earlier yes that covers `action` of `caller` in the turn `task`.
    pub(super) fn approved_earlier(
        &self,
        caller: &str,
        task: &str,
        scope: &Permission,
        action: &Action<'_>,
    ) -> Option<String> {
        let narrows = action.narrows();
        (narrows.then(|| self.approved_for(caller, task, scope, action)))
            .flatten()
            .or_else(|| self.given(caller, task, action))
    }

    fn given(&self, caller: &str, task: &str, action: &Action<'_>) -> Option<String> {
        let same = same(action)?;
        // The person may have asked to be asked every time since.
        if !self.small_runs(caller, Some(task)) {
            return None;
        }
        let approvals = self.approvals();
        let found = (approvals.given.iter())
            .find(|given| given.caller == caller && given.task == task && given.same == same);
        found.map(|given| given.approval_id.clone())
    }

    /// The approval the person gave `caller` for the rest of `task` that covers `action`.
    fn approved_for(
        &self,
        caller: &str,
        task: &str,
        scope: &Permission,
        action: &Action<'_>,
    ) -> Option<String> {
        let target = action.target();
        let context = action.context();
        let approvals = self.approvals();
        let conversation = approvals.apps.conversation_of(task);
        approvals
            .tasks
            .iter()
            .find(|a| {
                let page = a.page.as_ref().map(|(v, s)| (v.as_str(), s.as_str()));
                let same =
                    a.task == task || (a.conversation.is_some() && a.conversation == conversation);
                a.caller == caller
                    && same
                    && page == action.page()
                    && std::mem::discriminant(&a.scope) == std::mem::discriminant(scope)
                    && a.context == context
                    && scope_allows(&a.scope, &target)
            })
            .map(|a| a.approval_id.clone())
    }
}

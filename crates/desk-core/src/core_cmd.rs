//! The cmd side of `Core`: the one command registry (ADR 0017). Every caller registers its own
//! commands (the runtime registers the desk's built-in ones as `desk`); cmd.invoke checks the
//! caller's `cmd:invoke` grant and the args, then the provider hears `cmd.invoked`, runs the command
//! and answers with cmd.answer, which reaches the caller as `cmd.answered`. The registry tracks
//! irreversible commands from the desk or an app manifest (ADR 0078). Commands that name an
//! `undo` land on the desk's undo stack (`core_undo`, ADR 0077). What a registration leaves out comes
//! from the manifest (`core_tools::described`), and commands marked `agent` are agents' tools
//! (`core_tools`, ADR 0088).

#[path = "core_cmd_context.rs"]
mod context;

pub(crate) use context::AgentInvocation;

use std::collections::BTreeMap;
use std::sync::MutexGuard;

use desk_bridge::{
    BridgeEvent, CmdAnswerParams, CmdAnswerResult, CmdAnsweredData, CmdAnsweredEvent,
    CmdChangedData, CmdChangedEvent, CmdInvokeParams, CmdInvokeResult, CmdInvokedData,
    CmdRegisterParams, CmdRegisterResult, CmdUnregisterParams, CmdUnregisterResult, CommandChange,
    CommandFailure, CommandFailureCode, CommandInfo, ErrorCode, EventName, Permission,
};
use serde_json::{Map, Value};

use crate::agents::agent_of;
use crate::approval_provider::ProviderApproval;
use crate::approvals::{Action, current_task};
use crate::core_cmd_args::{check_args, coerce_args};
use crate::handler::{Answer, Core, error, json};

/// Why an invocation runs: asked for, or the undo stack's inverse or redo (`core_undo`).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Kind {
    Command,
    Undo,
    Redo,
}

struct Invocation {
    id: String,
    caller: String,
    provider: String,
    args: Option<Map<String, Value>>,
    /// The command's inverse when it has one: an ok answer lands on the undo stack.
    undo: Option<String>,
    kind: Kind,
    approval: Option<ProviderApproval>,
    agent: Option<AgentInvocation>,
    /// The agent, MCP server or routine it is for: whose grants the provider's spawns run within.
    holder: Option<String>,
    delegation: Option<context::DelegatedOperation>,
    /// Its desk turn (one of Eris's: her act, ADR 0655); a redo's entry's group and request.
    turn: Option<String>,
    again: Option<(Option<String>, Option<String>)>,
}

/// Registered commands in registration order, and the invocations still waiting for an answer.
#[derive(Default)]
pub(crate) struct Commands {
    order: Vec<String>,
    by_id: BTreeMap<String, CommandInfo>,
    next: u64,
    pending: BTreeMap<String, Invocation>,
}

impl Core {
    pub(crate) fn cmd_register(&self, caller: &str, params: CmdRegisterParams) -> Answer {
        self.register_info(self.described(caller, params)?)
    }

    /// Register a command described for its provider; the core describes its own (ADR 0481).
    pub(crate) fn register_info(&self, info: CommandInfo) -> Answer {
        let caller = info.provider.clone();
        let change = {
            let mut commands = self.commands();
            match commands.by_id.get(&info.id) {
                Some(existing) if existing.provider != caller => {
                    return Err(error(
                        ErrorCode::AlreadyExists,
                        format!("{} is provided by {}", info.id, existing.provider),
                    ));
                }
                Some(_) => CommandChange::Updated,
                None => {
                    commands.order.push(info.id.clone());
                    CommandChange::Registered
                }
            }
        };
        let id = info.id.clone();
        self.commands().by_id.insert(id.clone(), info);
        self.cmd_changed(&id, change, &caller);
        json(CmdRegisterResult {})
    }

    pub(crate) fn cmd_unregister(&self, caller: &str, params: CmdUnregisterParams) -> Answer {
        let provided = self
            .commands()
            .by_id
            .get(&params.id)
            .is_some_and(|c| c.provider == caller);
        if !provided {
            return Err(error(
                ErrorCode::NotFound,
                format!("{caller} provides no command {}", params.id),
            ));
        }
        self.remove_command(&params.id);
        // Its provider took it back: what still waits on it would wait forever.
        let message = format!("{} was unregistered before it answered", params.id);
        self.cancel_waiting(|i| i.provider == caller && i.id == params.id, &message);
        json(CmdUnregisterResult {})
    }

    pub(crate) fn cmd_invoke(&self, caller: &str, params: CmdInvokeParams) -> Answer {
        let scope = Permission::CmdInvoke(params.scope);
        // Made for another caller (a view an agent opened runs its source): that caller is checked
        // too, as if it called, and an agent's irreversible call waits for the person, so an app
        // that runs commands on another's word never lends it grants of its own.
        let made_for = match params.on_behalf_of.as_deref() {
            Some(other) if other != caller => other,
            _ => caller,
        };
        // For a view an app supplies, that app is checked first (ADR 0948).
        let target = crate::perm::Target::CommandId(&params.id);
        self.check_view(caller, params.view.as_ref(), &scope, &target)?;
        let invocation_id = self.start_invocation_for(
            caller,
            made_for,
            &scope,
            &params.id,
            params.args,
            Kind::Command,
        )?;
        json(CmdInvokeResult { invocation_id })
    }

    /// Check scope and args, hold an agent when needed, then deliver `cmd.invoked` (ADR 0078).
    pub(crate) fn start_invocation(
        &self,
        caller: &str,
        scope: &Permission,
        id: &str,
        args: Option<Map<String, Value>>,
        kind: Kind,
    ) -> Result<String, desk_bridge::BridgeError> {
        self.start_invocation_for(caller, caller, scope, id, args, kind)
    }

    /// `start_invocation`, the call made by `caller` for `made_for`: the run and the hold are
    /// `made_for`'s, the answer goes back to `caller`.
    fn start_invocation_for(
        &self,
        caller: &str,
        made_for: &str,
        scope: &Permission,
        id: &str,
        args: Option<Map<String, Value>>,
        kind: Kind,
    ) -> Result<String, desk_bridge::BridgeError> {
        let (info, review) = match kind {
            Kind::Command => {
                let (info, held) = self.checked_command(caller, scope, id, args.as_ref())?;
                if made_for == caller {
                    (info, held)
                } else {
                    let (_, also) = self.checked_command(made_for, scope, id, args.as_ref())?;
                    (info, held || also)
                }
            }
            Kind::Undo | Kind::Redo => (self.command(id), false),
        };
        // The run and the hold are the agent's the call was made for, else the caller's.
        let asked_for = made_for;
        let made_for = if agent_of(made_for).is_some() {
            made_for
        } else {
            caller
        };
        let holder = Self::confined_caller([made_for, asked_for]);
        let info = info.ok_or_else(|| error(ErrorCode::NotFound, format!("no command {id}")))?;
        // An agent reaches an app Eris made once its review is allowed (ADR 0949).
        self.reviewed_call(made_for, &info.provider, scope)?;
        // A boolean or a number a model quoted is read as the schema asks, then checked.
        let args = match &info.args_schema {
            Some(schema) => {
                let args = coerce_args(schema, args);
                check_args(schema, args.as_ref())?;
                args
            }
            None => args,
        };
        let args = self.calendar_card_args(id, args)?;
        let operation_review = self.operation_reviewed(review, &info, args.as_ref())?;
        let delegation = self.delegation(kind, &info);
        let review = review && delegation.is_none();
        let invoke = Action::Invoke {
            id,
            args: args.as_ref(),
        };
        // An agent's call is a run from here on (ADR 0100), waiting while it is held.
        let run = self.run_started(made_for, id, args.as_ref());
        let held = self.held_as(run.as_deref(), || match kind {
            Kind::Command => self.hold_checked(made_for, scope, invoke, review),
            Kind::Undo | Kind::Redo => self.hold(made_for, scope, invoke),
        });
        let held = held.and_then(|()| {
            if review && self.command(id).as_ref() != Some(&info) {
                return Err(error(
                    ErrorCode::Cancelled,
                    format!("{id} changed before it ran"),
                ));
            }
            Ok(())
        });
        if let (Some(run), Err(refused)) = (&run, &held) {
            self.run_went_on(run, Err(&refused.message));
        }
        held?;
        let file_open_granted = self.file_open_granted(caller, id, &info.provider, args.as_ref());
        let task = current_task();
        let official_asked =
            self.official_asked_mark(made_for, id, &info.provider, args.as_ref(), task.as_deref());
        let apps_asked =
            self.apps_asked_mark(made_for, id, &info.provider, args.as_ref(), task.as_deref());
        let approval = self.provider_approval(caller, review, &info, args.as_ref());
        let approved = (approval.is_some() || operation_review).then_some(true);
        let invocation_id = {
            let mut commands = self.commands();
            commands.next += 1;
            let invocation_id = format!("i-{}", commands.next);
            commands.pending.insert(
                invocation_id.clone(),
                Invocation {
                    id: id.to_owned(),
                    caller: caller.to_owned(),
                    provider: info.provider.clone(),
                    args: args.clone(),
                    undo: info.undo.clone(),
                    kind,
                    approval,
                    agent: run.as_ref().map(|run| AgentInvocation {
                        caller: made_for.to_owned(),
                        run: run.clone(),
                        turn: current_task(),
                    }),
                    holder,
                    delegation,
                    turn: current_task(),
                    again: None,
                },
            );
            invocation_id
        };
        if let Some(run) = &run {
            self.run_went_on(run, Ok(&invocation_id));
        }
        self.note_invoked(&invocation_id, id, caller, &info.provider);
        let data = CmdInvokedData {
            invocation_id: invocation_id.clone(),
            id: id.to_owned(),
            args,
            caller: caller.to_owned(),
            on_behalf_of: (made_for != caller).then(|| made_for.to_owned()),
            approved,
            turn: current_task(),
            file_open_granted,
            official_asked,
            apps_asked,
        };
        self.deliver_invoked(info.provider, data);
        Ok(invocation_id)
    }

    pub(crate) fn cmd_answer(&self, caller: &str, mut params: CmdAnswerParams) -> Answer {
        let invocation = {
            let mut commands = self.commands();
            match commands.pending.get(&params.invocation_id) {
                Some(i) if i.provider == caller => commands.pending.remove(&params.invocation_id),
                _ => None,
            }
        }
        .ok_or_else(|| {
            error(
                ErrorCode::NotFound,
                format!("{caller} has no invocation {}", params.invocation_id),
            )
        })?;
        self.keep_answer(invocation.turn.as_deref(), &invocation.id, &mut params);
        self.answered(
            &params.invocation_id,
            invocation,
            params.result,
            params.error,
        );
        json(CmdAnswerResult {})
    }

    /// A provider stopped (its app was turned off or removed): its commands go, and invocations
    /// still waiting on it are answered `cancelled`.
    pub(crate) fn drop_provider(&self, provider: &str) {
        let ids: Vec<String> = self
            .commands()
            .by_id
            .values()
            .filter(|c| c.provider == provider)
            .map(|c| c.id.clone())
            .collect();
        for id in ids {
            self.remove_command(&id);
        }
        let message = format!("{provider} stopped before it answered");
        self.cancel_waiting(|i| i.provider == provider, &message);
    }

    /// Answer every waiting invocation `which` picks `cancelled`, with `message`.
    fn cancel_waiting(&self, which: impl Fn(&Invocation) -> bool, message: &str) {
        let waiting: Vec<(String, Invocation)> = {
            let mut commands = self.commands();
            let keys: Vec<String> = commands
                .pending
                .iter()
                .filter(|(_, i)| which(i))
                .map(|(k, _)| k.clone())
                .collect();
            keys.into_iter()
                .filter_map(|k| commands.pending.remove(&k).map(|i| (k, i)))
                .collect()
        };
        for (invocation_id, invocation) in waiting {
            let failure = CommandFailure {
                code: CommandFailureCode::Cancelled,
                message: message.to_owned(),
            };
            self.answered(&invocation_id, invocation, None, Some(failure));
        }
    }

    fn remove_command(&self, id: &str) {
        let removed = {
            let mut commands = self.commands();
            commands.order.retain(|other| other != id);
            commands.by_id.remove(id)
        };
        if let Some(info) = removed {
            self.cmd_changed(id, CommandChange::Unregistered, &info.provider);
        }
    }

    fn answered(
        &self,
        invocation_id: &str,
        invocation: Invocation,
        result: Option<Value>,
        error: Option<CommandFailure>,
    ) {
        self.note_answered(invocation_id, error.as_ref().map(|failure| failure.code));
        let failure = error
            .as_ref()
            .map(|f| (f.code == CommandFailureCode::Cancelled, f.message.as_str()));
        self.run_answered(invocation_id, result.as_ref(), failure);
        // An ok answer of an undoable command lands on the undo stack; an inverse's does not, and a
        // redo's leaves what is left to redo (ADR 0077).
        // One of Eris's acts is kept, and its entry carries her request's group (ADR 0655).
        let ok = error.is_none() && invocation.kind == Kind::Command;
        let turn = invocation.turn.as_deref().filter(|_| ok);
        let hers = turn.and_then(|turn| {
            self.her_act(
                &invocation.id,
                &invocation.caller,
                turn,
                invocation.undo.is_some(),
            )
        });
        if let (None, Some(inverse), false) =
            (&error, &invocation.undo, invocation.kind == Kind::Undo)
        {
            let mut entry = self.command_entry(
                &invocation.id,
                invocation.args.clone(),
                result.clone(),
                &invocation.caller,
                inverse,
            );
            if let Some((group, request)) = hers.or_else(|| invocation.again.clone()) {
                (entry.group, entry.request) = (group, request);
            }
            self.push_undo(entry, invocation.kind == Kind::Command);
        }
        self.events()
            .publish(BridgeEvent::CmdAnswered(CmdAnsweredEvent {
                event: Default::default(),
                data: CmdAnsweredData {
                    invocation_id: invocation_id.to_owned(),
                    id: invocation.id,
                    caller: invocation.caller,
                    ok: error.is_none(),
                    result: if error.is_none() { result } else { None },
                    error,
                },
            }));
    }

    /// Answer the waiting invocation `invocation_id` with `failure` for its provider (agent.cancel):
    /// its caller hears it cancelled, and a late answer from the provider finds nothing.
    pub(crate) fn cancel_invocation(&self, invocation_id: &str, failure: CommandFailure) -> bool {
        let invocation = self.commands().pending.remove(invocation_id);
        let Some(invocation) = invocation else {
            return false;
        };
        self.answered(invocation_id, invocation, None, Some(failure));
        true
    }

    /// Redo `invocation_id`'s answer keeps `entry`'s group and request (ADR 0655).
    pub(crate) fn regroup(&self, invocation_id: &str, entry: &desk_bridge::UndoEntry) {
        if let Some(invocation) = self.commands().pending.get_mut(invocation_id) {
            invocation.again = Some((entry.group.clone(), entry.request.clone()));
        }
    }

    /// The registered command `id`.
    pub(crate) fn command(&self, id: &str) -> Option<CommandInfo> {
        self.commands().by_id.get(id).cloned()
    }

    /// The registered commands, in registration order.
    pub(crate) fn registered(&self) -> Vec<CommandInfo> {
        let commands = self.commands();
        let all = commands
            .order
            .iter()
            .filter_map(|id| commands.by_id.get(id));
        all.cloned().collect()
    }

    /// `cmd.changed` for the provider and the callers subscribed to it.
    fn cmd_changed(&self, id: &str, change: CommandChange, provider: &str) {
        let to = self.recipients(EventName::CmdChanged, vec![provider.to_owned()]);
        self.events().publish_to(
            to,
            BridgeEvent::CmdChanged(CmdChangedEvent {
                event: Default::default(),
                data: CmdChangedData {
                    id: id.to_owned(),
                    change,
                    provider: provider.to_owned(),
                },
            }),
        );
    }

    fn commands(&self) -> MutexGuard<'_, Commands> {
        self.commands
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
    }
}

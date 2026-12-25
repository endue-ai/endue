//! brain.run (ED-16, ADR 0496): an agent other than Eris gives the desk a line, and the desk's loop
//! works on it with the desk's brain and tools, in a conversation of its own. Every tool call of
//! the turn runs as the caller, whatever agent the brain names: its own grants and allowlist apply,
//! a scope is asked for at its first use, and nothing the person granted Eris does. The turn reads
//! none of Eris's memory, keeps no episode, offers no desk-remember and leaves the desk's session
//! alone. A call that waits for the person's approval says so (`waiting`); with nobody to answer,
//! the approval is held, never decided for the person. No always grant lets such a call through
//! unasked (ADR 0664): the turn may run with nobody there. The caller leaving stops the turn, as
//! brain.stop does, unless a call of it waits for an approval: that stays for the person.

use std::collections::HashMap;
use std::sync::{Arc, Mutex, MutexGuard, Weak};

use desk_brain::{ToolCall, ToolDefinition, TurnContext};
use desk_bridge::{
    BrainAttachment, BrainConversePermission, BrainDesk, BrainRunParams, BrainRunResult,
    BrainStopParams, BrainTurnData, BrainTurnEvent, BrainTurnKind, BrainTurnReason, BrainTurnTool,
    BridgeEvent, ErrorCode, MemoryStep, Permission,
};
use serde_json::Value;

use crate::agent_tools::ERIS;
use crate::agent_tools_group::echo;
use crate::agents::agent_of;
use crate::answer_shown::Shown;
use crate::approvals::Action;
use crate::conversation::{BrainMode, BrainOptions, Conversation, Tools};
use crate::conversation_tools::{GroupEvent, Ran};
use crate::desk_context::Said;
use crate::eris_context::DESK_REMEMBER;
use crate::handler::{Answer, Core, error, json};
use crate::perm::Target;

/// The brain.run turns going on, by turn id.
#[derive(Default)]
pub(crate) struct Runs(Mutex<HashMap<String, Run>>);

struct Run {
    caller: String,
    /// Keeps the turn's tools alive: its conversation holds them weakly.
    _tools: Arc<AgentTools>,
    /// A call of the turn waits for the person's approval.
    waiting: bool,
}

impl Runs {
    fn lock(&self) -> MutexGuard<'_, HashMap<String, Run>> {
        self.0
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
    }
}

impl Core {
    pub(crate) fn brain_run(&self, caller: &str, params: BrainRunParams) -> Answer {
        if agent_of(caller).is_none_or(|agent| agent == ERIS) {
            let why = format!("brain.run is an agent's own turn; {caller} is not one");
            return Err(error(ErrorCode::PermissionDenied, why));
        }
        self.check(
            caller,
            &Permission::BrainConverse(params.scope),
            &Target::None,
        )?;
        let unsupported = || error(ErrorCode::Unsupported, "no brain is configured".to_owned());
        let picked = self.talking().ok_or_else(unsupported)?;
        let me = self
            .me
            .get()
            .and_then(Weak::upgrade)
            .ok_or_else(unsupported)?;
        let text = params.text.trim();
        if text.is_empty() {
            let why = "brain.run needs some text".to_owned();
            return Err(error(ErrorCode::InvalidParams, why));
        }
        let bytes = params.attachments.unwrap_or_default().into_iter();
        let given: Vec<BrainAttachment> = bytes.map(BrainAttachment::BrainAttachedBytes).collect();
        let read = self.read_attachments(&given, false)?;
        let tools = Arc::new(AgentTools {
            core: Arc::downgrade(&me),
            caller: caller.to_owned(),
        });
        let conversation = picked.conversation.own();
        conversation.route(Arc::downgrade(&tools) as Weak<dyn Tools>);
        let said = Said {
            desk: None,
            attached: read.items,
            person: false,
            own: None,
            language: None,
            primer: None,
            going: None,
            after: None,
            spoken: false,
            conversation: None,
        };
        let turn = conversation.next_turn();
        self.turn_stops.said(&turn, caller, None);
        let run = Run {
            caller: caller.to_owned(),
            _tools: tools,
            waiting: false,
        };
        self.brain_runs.lock().insert(turn.clone(), run);
        conversation.say(&turn, text, said, None);
        json(BrainRunResult { turn_id: turn })
    }

    /// Whether `turn` is a brain.run turn.
    pub(crate) fn is_brain_run(&self, turn: Option<&str>) -> bool {
        turn.is_some_and(|turn| self.brain_runs.lock().contains_key(turn))
    }

    /// A call of brain.run turn `turn` waits for the person to approve `action`, or (`None`) no
    /// longer waits. Whoever runs the turn hears what waits, when someone may answer.
    pub(crate) fn brain_run_waits(&self, turn: Option<&str>, action: Option<&Action<'_>>) {
        let Some(turn) = turn else { return };
        match self.brain_runs.lock().get_mut(turn) {
            Some(run) => run.waiting = action.is_some(),
            None => return,
        }
        if let Some(action) = action.filter(|_| !self.answerers().is_empty()) {
            let data = BrainTurnData {
                turn_id: turn.to_owned(),
                kind: BrainTurnKind::Waiting,
                text: Some(format!("waits for the person: {}", prompter_reason(action))),
                structured: None,
                tool: None,
                reason: None,
            };
            let event = BrainTurnEvent {
                event: Default::default(),
                data,
            };
            self.events().publish(BridgeEvent::BrainTurn(event));
        }
    }

    /// Whether the Prompter approves `caller`'s act when nobody holds perm:manage. It is never
    /// asked for a brain.run turn's: nobody approves for a person who is not there (ADR 0496).
    pub(crate) fn unheard(
        &self,
        turn: Option<&str>,
        caller: &str,
        scope: &Permission,
        action: &Action<'_>,
    ) -> bool {
        !self.is_brain_run(turn)
            && self.while_asking(|| {
                let reason = prompter_reason(action);
                self.prompter.ask(caller, scope, &reason)
            })
    }

    /// `caller` left the socket: its brain.run turns stop as brain.stop stops them, but for one
    /// that waits on an approval, which stays for the person.
    pub(crate) fn brain_runs_left(&self, caller: &str) {
        let turns: Vec<String> = {
            let runs = self.brain_runs.lock();
            let going = runs
                .iter()
                .filter(|(_, r)| r.caller == caller && !r.waiting);
            going.map(|(turn, _)| turn.clone()).collect()
        };
        for turn_id in turns {
            let scope = BrainConversePermission {
                permission: Default::default(),
            };
            let _ = self.brain_stop(caller, BrainStopParams { turn_id, scope });
        }
    }
}

impl Conversation {
    /// A conversation of its own on the same brain (brain.run, ED-16): its session is kept in
    /// memory, never in the desk's session file, and its turn ids follow the desk's.
    pub(crate) fn own(&self) -> Arc<Conversation> {
        let options = BrainOptions {
            state_file: None,
            ..self.options().clone()
        };
        let (turns, asks) = (Arc::clone(&self.turns), Arc::clone(&self.asks));
        Conversation::counted(
            self.brain().clone(),
            self.events().clone(),
            options,
            turns,
            asks,
        )
    }
}

/// What a brain.run turn asks of the core: the core's tools, run as the caller.
struct AgentTools {
    core: Weak<Core>,
    caller: String,
}

impl AgentTools {
    fn core(&self) -> Option<Arc<Core>> {
        self.core.upgrade()
    }
}

impl Tools for AgentTools {
    fn step(&self, call: &ToolCall) -> Option<BrainTurnTool> {
        Tools::step(self.core()?.as_ref(), call)
    }

    fn run(&self, turn: &str, call: &ToolCall) -> (Value, bool) {
        match self.core() {
            Some(core) if call.name != "echo" => core.run_as(turn, Some(self.caller.clone()), call),
            _ => echo(call),
        }
    }

    fn shown(&self, turn: &str) -> Shown {
        self.core()
            .map(|core| core.answers_shown.take(turn))
            .unwrap_or_default()
    }

    fn together(&self, call: &ToolCall) -> Option<String> {
        self.core()?.together_key(call)
    }

    fn on_screen(&self, call: &ToolCall) -> bool {
        self.core().is_some_and(|core| core.acts_on_screen(call))
    }

    fn run_group(
        &self,
        turn: &str,
        calls: &[ToolCall],
        most: usize,
        on: &mut dyn FnMut(GroupEvent),
    ) {
        let caller = Some(self.caller.clone());
        match self.core() {
            Some(core) => core.run_group_as(turn, calls, most, &|_| caller.clone(), on),
            None => {
                for (at, call) in calls.iter().enumerate() {
                    on(GroupEvent::Started(at));
                    let (output, failed) = echo(call);
                    let shown = Shown::default();
                    on(GroupEvent::Done(
                        at,
                        Ran {
                            output,
                            failed,
                            shown,
                        },
                    ));
                }
            }
        }
    }

    fn ended(&self, turn: &str) {
        if let Some(core) = self.core() {
            Tools::ended(core.as_ref(), turn);
            core.brain_runs.lock().remove(turn);
        }
    }

    fn stop(&self, turn: &str) -> Option<Arc<std::sync::atomic::AtomicBool>> {
        Tools::stop(self.core()?.as_ref(), turn)
    }

    fn failed(
        &self,
        turn: &str,
        mode: &BrainMode,
        reason: BrainTurnReason,
        why: Option<desk_brain::BrainFailure>,
    ) {
        if let Some(core) = self.core() {
            Tools::failed(core.as_ref(), turn, mode, reason, why);
        }
    }

    /// The desk's tools, for no desk in front, without Eris's desk-remember.
    fn offer(
        &self,
        turn: &str,
        _desk: Option<&BrainDesk>,
        line: &str,
    ) -> Option<Vec<ToolDefinition>> {
        let mut tools = self.core()?.offer(turn, None, line)?;
        tools.retain(|tool| tool.name != DESK_REMEMBER);
        Some(tools)
    }

    /// None of Eris's memory.
    fn context(&self, _line: &str) -> Option<TurnContext> {
        None
    }

    /// No episode: the turn is not Eris's.
    fn finished(&self, _asked: &str, _answered: &str, _steps: Vec<MemoryStep>) {}
}

/// What the Prompter is asked when nobody holds perm:manage, and what a waiting call says.
fn prompter_reason(action: &Action<'_>) -> String {
    format!(
        "Approve {} of {}: it cannot be undone",
        action.method(),
        action.target_text()
    )
}

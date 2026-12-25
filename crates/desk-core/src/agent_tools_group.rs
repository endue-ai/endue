//! The brain's tool calls of one answer, run together (ADR 0776), and the wait for a command's
//! answer that every call shares. Calls start one after another, in the brain's order and on the
//! turn's own thread, so each runs under its turn's task as before and the desk hears them in the
//! order the turn shows them; a command's answer is then waited for beside the others, at most
//! `most` at a time. Which calls may go together is `together_key`: reads, or calls of one command
//! that changes something for several targets. A call that may wait for the person, cannot be
//! undone, moves the pointer or presses keys, or is not a command at all runs alone, in its place.

use std::sync::mpsc::{Receiver, RecvTimeoutError};
use std::time::{Duration, Instant};

use desk_brain::ToolCall;
use desk_bridge::{BridgeEvent, BridgeRequest, BridgeResponse, ErrorCode};
use serde_json::{Value, json};

use crate::answer_shown::Shown;
use crate::approval_action::ENDS_WORK;
use crate::approvals::in_task;
use crate::conversation_tools::{GroupEvent, Ran};
use crate::core_tools::DESK_TOOLS;
use crate::handler::{Core, error};
use crate::work::is_work_command;

/// How long a command run from a tool call may take to answer.
const COMMAND_WAIT: Duration = Duration::from_secs(300);
/// How often a call waiting on a command looks whether its turn was stopped.
const STOP_POLL: Duration = Duration::from_millis(100);
/// The key of the calls that only read: any of them may run beside the others.
const READS: &str = "reads";
/// The app whose commands act on the computer itself: the pointer, the keys, its apps.
pub(crate) const COMPUTER: &str = "endue.computer";

/// What starting a call came to: answered at once, or a command's invocation to wait for.
enum Begun {
    Answered((Value, bool)),
    Waiting(String),
}

/// A command a call started, waited for: its invocation, the call's place and its deadline.
struct Wait {
    invocation: String,
    at: usize,
    until: Instant,
}

impl Core {
    /// Which calls of one answer may run beside this one: those with the same key. Reads go
    /// together; a command that changes something goes with more calls of itself, as long as it
    /// needs no approval and leaves the pointer and keys alone. Anything else runs alone.
    pub(crate) fn together_key(&self, call: &ToolCall) -> Option<String> {
        if call.name == DESK_TOOLS {
            return Some(READS.to_owned());
        }
        let Ok(BridgeRequest::CmdInvoke(invoke)) = self.tool_request(call) else {
            return None;
        };
        let info = self.command(&invoke.params.id)?;
        if info.irreversible == Some(true) || ENDS_WORK.contains(&info.id.as_str()) {
            return None;
        }
        if info.read_only == Some(true) {
            return Some(READS.to_owned());
        }
        // Changes of files and programs in a folder depend on the ones before them.
        (info.provider != COMPUTER && !is_work_command(&info)).then_some(info.id)
    }

    /// Whether `call` acts on the person's screen (ADR 0899): a command of the computer app that does
    /// not only read.
    pub(crate) fn acts_on_screen(&self, call: &ToolCall) -> bool {
        let Ok(BridgeRequest::CmdInvoke(invoke)) = self.tool_request(call) else {
            return false;
        };
        let info = self.command(&invoke.params.id);
        info.is_some_and(|info| info.provider == COMPUTER && info.read_only != Some(true))
    }

    /// Run `calls` of turn `turn`, each as the caller `caller_of` names, starting them in order
    /// with at most `most` waiting at a time; `on` hears each start and each end. A stopped turn
    /// starts no more calls, and those still waiting end as sent.
    pub(crate) fn run_group_as(
        &self,
        turn: &str,
        calls: &[ToolCall],
        most: usize,
        caller_of: &dyn Fn(&ToolCall) -> Option<String>,
        on: &mut dyn FnMut(GroupEvent),
    ) {
        let events = self.answers();
        let mut waiting: Vec<Wait> = Vec::new();
        let mut next = 0;
        while next < calls.len() || !waiting.is_empty() {
            while waiting.len() < most.max(1)
                && next < calls.len()
                && !self.turn_stops.stopped(turn)
            {
                let (at, call) = (next, &calls[next]);
                next += 1;
                on(GroupEvent::Started(at));
                match self.start_as(turn, caller_of(call), call) {
                    Begun::Answered((output, failed)) => {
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
                    Begun::Waiting(invocation) => {
                        let until = Instant::now() + COMMAND_WAIT;
                        waiting.push(Wait {
                            invocation,
                            at,
                            until,
                        });
                    }
                }
            }
            if waiting.is_empty() {
                if self.turn_stops.stopped(turn) {
                    return;
                }
                continue;
            }
            let (wait, (output, failed)) = self.wait_one(turn, &events, &mut waiting);
            // What a routine's run got back is its own change (ADR 0501).
            self.mark_turn(turn, &output);
            let shown = self.answers_shown.claim(turn, &wait.invocation);
            on(GroupEvent::Done(
                wait.at,
                Ran {
                    output,
                    failed,
                    shown,
                },
            ));
        }
    }

    /// cmd.invoke as `caller`, then the command's answer (`cmd.answered`) as the tool's output.
    pub(crate) fn invoke_for(
        &self,
        turn: &str,
        caller: &str,
        request: BridgeRequest,
    ) -> (Value, bool) {
        let events = self.answers();
        match self.start(turn, caller, request) {
            Begun::Answered(answered) => answered,
            Begun::Waiting(invocation) => {
                let until = Instant::now() + COMMAND_WAIT;
                let mut waiting = vec![Wait {
                    invocation,
                    at: 0,
                    until,
                }];
                self.wait_one(turn, &events, &mut waiting).1
            }
        }
    }

    /// What a group waits on: commands' answers.
    fn answers(&self) -> Receiver<BridgeEvent> {
        self.events()
            .subscribe_to(|event| matches!(event, BridgeEvent::CmdAnswered(_)))
    }

    /// Start `call` as `caller`: a command is invoked and waited for later, anything else answers.
    fn start_as(&self, turn: &str, caller: Option<String>, call: &ToolCall) -> Begun {
        if call.name == "echo" {
            return Begun::Answered(echo(call));
        }
        let Some(caller) = caller else {
            let anonymous = format!(
                "{} runs only for a tool call that names its agent; this one names none endue can use",
                call.name
            );
            let failed = error(ErrorCode::PermissionDenied, anonymous);
            return Begun::Answered((json!({ "error": failed }), true));
        };
        let request = match self.tool_request(call) {
            Ok(request) => request,
            Err(unknown) => {
                let failed = error(ErrorCode::InvalidParams, unknown);
                return Begun::Answered((json!({ "error": failed }), true));
            }
        };
        // An install the person did not ask for, before a routine's list (ADR 0867).
        if let Some(refused) = self.official_gate(turn, &request) {
            return Begun::Answered(refused);
        }
        // An update or removal of apps the person did not ask for (ADR 0929).
        if let Some(refused) = self.apps_gate(turn, &request) {
            return Begun::Answered(refused);
        }
        if let Some(refused) = self.routine_gate(turn, &request) {
            return Begun::Answered(refused);
        }
        let invoke = is_invoke(&request);
        let begun = self.start(turn, &caller, request);
        if let (true, Begun::Answered((output, _))) = (invoke, &begun) {
            self.mark_turn(turn, output);
        }
        begun
    }

    /// Send `request` as `caller` under turn `turn`: a command's invocation, or the answer.
    fn start(&self, turn: &str, caller: &str, request: BridgeRequest) -> Begun {
        let invoke = is_invoke(&request);
        match in_task(turn, || self.handle(caller, request)) {
            (BridgeResponse::BridgeSuccess(ok), _) if invoke => {
                let invocation = ok.result["invocationId"].as_str().unwrap_or_default();
                Begun::Waiting(invocation.to_owned())
            }
            (BridgeResponse::BridgeSuccess(ok), _) => Begun::Answered((ok.result, false)),
            (BridgeResponse::BridgeFailure(failure), denied) => {
                Begun::Answered(self.tool_error(caller, failure.error, denied))
            }
        }
    }

    /// Wait until one of `waiting` answers, runs out of time, or its turn is stopped: that wait,
    /// taken out, and its output.
    fn wait_one(
        &self,
        turn: &str,
        events: &Receiver<BridgeEvent>,
        waiting: &mut Vec<Wait>,
    ) -> (Wait, (Value, bool)) {
        loop {
            // A stopped turn waits no longer: the command was sent and cannot be taken back.
            if self.turn_stops.stopped(turn) {
                let sent = "stopped: the command was sent and cannot be taken back".to_owned();
                let output = json!({ "error": error(ErrorCode::Cancelled, sent) });
                return (waiting.remove(0), (output, true));
            }
            let now = Instant::now();
            // The person has as long as they need: a command's time stands still while they are asked.
            if self.work.asks(turn) {
                for wait in waiting.iter_mut() {
                    wait.until = now + COMMAND_WAIT;
                }
            }
            if let Some(at) = waiting.iter().position(|w| w.until <= now) {
                let late = format!("the command did not answer within {COMMAND_WAIT:?}");
                let output = json!({ "error": error(ErrorCode::Timeout, late) });
                return (waiting.remove(at), (output, true));
            }
            let soonest = waiting.iter().map(|w| w.until).min().unwrap_or(now);
            let left = soonest.saturating_duration_since(now);
            match events.recv_timeout(left.min(STOP_POLL)) {
                Ok(BridgeEvent::CmdAnswered(answered)) => {
                    let data = answered.data;
                    let Some(at) = waiting
                        .iter()
                        .position(|w| w.invocation == data.invocation_id)
                    else {
                        continue;
                    };
                    let output = match data.error {
                        Some(failure) if !data.ok => (json!({ "error": failure }), true),
                        _ => (data.result.unwrap_or(Value::Null), false),
                    };
                    return (waiting.remove(at), output);
                }
                Ok(_) | Err(RecvTimeoutError::Timeout) => {}
                Err(RecvTimeoutError::Disconnected) => {
                    for wait in waiting.iter_mut() {
                        wait.until = now;
                    }
                }
            }
        }
    }
}

/// Whether `request` runs a command.
pub(crate) fn is_invoke(request: &BridgeRequest) -> bool {
    matches!(request, BridgeRequest::CmdInvoke(_))
}

/// The tool endue runs for anyone: echo answers with its arguments. Any other is unknown here.
pub(crate) fn echo(call: &ToolCall) -> (Value, bool) {
    if call.name == "echo" {
        return (Value::Object(call.arguments.clone()), false);
    }
    let unknown = format!("endue has no tool named {}", call.name);
    (json!({ "error": unknown }), true)
}

//! The brain's tool calls, run by the core (CORE-14, ADR 0072). A call that names its agent
//! (`ToolCall.agentId`) runs as the caller `agent:<id>`: `echo`, any bridge method by its name with
//! the call's arguments as its params, or a command (ADR 0088): `desk-tools` answers cmd.tools,
//! `desk-run` runs `{ command, args }`, and a command's id or tool name runs it with the arguments
//! as its args, under the `cmd:invoke` scope of that one command. So the permission engine, the
//! agent's allowlist, the prompt and the `perm` log apply as to any caller. A command waits for its
//! answer. A call that names no agent runs `echo`, or a desk tool as Eris (`agent:eris`, ADR 0089),
//! never a bridge method. Failures come back as `{ error, reason? }`.
//! Each call runs as part of its desk turn, the task an approval's "Allow for this task" lasts for
//! (ADR 0078); a call the person did not approve says `reason: "not-approved"`.

use std::sync::mpsc::RecvTimeoutError;
use std::sync::{Arc, Weak};
use std::time::{Duration, Instant};

use desk_brain::{ToolCall, ToolDefinition, TurnContext};
use desk_bridge::{
    BrainDesk, BrainTurnReason, BrainTurnTool, BridgeError, BridgeEvent, BridgeRequest,
    BridgeResponse, ErrorCode, LogLevel, MemoryStep,
};
use serde_json::{Map, Value, json};

use crate::agents::agent_caller;
use crate::answer_shown::Shown;
use crate::approvals::in_task;
use crate::conversation::{BrainMode, Tools};
use crate::conversation_tools::call_step;
use crate::core_tools::{DESK_RUN, DESK_TOOLS};
use crate::eris_context::{DESK_REMEMBER, remember_request};
use crate::handler::{Core, error};

/// How long a command run from a tool call may take to answer.
const COMMAND_WAIT: Duration = Duration::from_secs(300);
/// How often a call waiting on a command looks whether its turn was stopped.
const STOP_POLL: Duration = Duration::from_millis(100);

impl Core {
    /// Run the brain's tool calls through this core from now on, each as the agent that asks for
    /// it. Without it the brain gets `echo` only. Call it once the core is shared.
    pub fn route_tools(self: &Arc<Self>) {
        let _ = self.me.set(Arc::downgrade(self));
        let _ = self.routines.me.set(Arc::downgrade(self));
        let tools: Weak<dyn Tools> = Arc::downgrade(self) as Weak<Core>;
        if let Some(conversation) = &self.conversation {
            conversation.route(tools.clone());
        }
        self.route_choice(tools);
    }

    /// The tool's output from a bridge failure, with why the agent was refused when it was.
    fn tool_error(&self, caller: &str, failed: BridgeError, denied: bool) -> (Value, bool) {
        if denied {
            return (json!({ "error": failed, "reason": "not-approved" }), true);
        }
        let reason = failed
            .permission
            .as_ref()
            .filter(|_| failed.code == ErrorCode::PermissionDenied)
            .and_then(|scope| {
                let earlier = self.refused_earlier(caller, scope);
                let capped = self.capped(caller, scope);
                capped.or(earlier.then_some(desk_bridge::RefusalReason::RefusedEarlier))
            });
        let mut output = json!({ "error": failed });
        if let Some(reason) = reason {
            output["reason"] = json!(reason);
        }
        (output, true)
    }

    /// cmd.invoke as `caller`, then the command's answer (`cmd.answered`) as the tool's output.
    pub(crate) fn invoke_for(
        &self,
        turn: &str,
        caller: &str,
        request: BridgeRequest,
    ) -> (Value, bool) {
        let events = self.events().subscribe_to(|event| {
            matches!(
                event,
                BridgeEvent::AgentsRun(_) | BridgeEvent::CmdAnswered(_)
            )
        });
        let started = match in_task(turn, || self.handle(caller, request)) {
            (BridgeResponse::BridgeSuccess(ok), _) => ok.result,
            (BridgeResponse::BridgeFailure(failure), denied) => {
                return self.tool_error(caller, failure.error, denied);
            }
        };
        let invocation = started["invocationId"].as_str().unwrap_or_default();
        let deadline = Instant::now() + COMMAND_WAIT;
        loop {
            // A stopped turn waits no longer: the command was sent and cannot be taken back.
            if self.turn_stops.stopped(turn) {
                let sent = "stopped: the command was sent and cannot be taken back".to_owned();
                return (json!({ "error": error(ErrorCode::Cancelled, sent) }), true);
            }
            let left = deadline.saturating_duration_since(Instant::now());
            match events.recv_timeout(left.min(STOP_POLL)) {
                // A local agent run the command started is the turn's: brain.stop stops it too.
                Ok(BridgeEvent::AgentsRun(run))
                    if run.data.kind == desk_bridge::LocalAgentRunKind::Started =>
                {
                    self.turn_stops.ran(turn, &run.data.run_id);
                }
                Ok(BridgeEvent::CmdAnswered(answered))
                    if answered.data.invocation_id == invocation =>
                {
                    let data = answered.data;
                    return match data.error {
                        Some(failure) if !data.ok => (json!({ "error": failure }), true),
                        _ => (data.result.unwrap_or(Value::Null), false),
                    };
                }
                Ok(_) => {}
                Err(RecvTimeoutError::Timeout) if !left.is_zero() => {}
                Err(RecvTimeoutError::Timeout | RecvTimeoutError::Disconnected) => {
                    let late = format!("the command did not answer within {COMMAND_WAIT:?}");
                    return (json!({ "error": error(ErrorCode::Timeout, late) }), true);
                }
            }
        }
    }

    /// The bridge request a tool call makes: the bridge method it names, cmd.tools for desk-tools,
    /// or cmd.invoke of the command desk-run or the call's name names.
    fn tool_request(&self, call: &ToolCall) -> Result<BridgeRequest, String> {
        let arguments = Value::Object(call.arguments.clone());
        if call.name == DESK_TOOLS {
            let request = json!({ "id": 0, "method": "cmd.tools", "params": arguments });
            let bad = "desk-tools takes { query?, limit? }";
            return serde_json::from_value(request).map_err(|_| bad.to_owned());
        }
        if call.name == DESK_REMEMBER {
            return remember_request(&call.arguments);
        }
        if call.name == DESK_RUN {
            let command = call.arguments.get("command").and_then(Value::as_str);
            let args = call.arguments.get("args").cloned().unwrap_or(json!({}));
            let only = call.arguments.keys().all(|k| k == "command" || k == "args");
            return match (command, args) {
                (Some(id), Value::Object(args)) if only => match self.command_named(id) {
                    Some(id) => invoke(&id, args),
                    None => Err(format!("endue has no command {id}")),
                },
                _ => Err("desk-run takes { command, args? }, args an object".to_owned()),
            };
        }
        let request = json!({ "id": 0, "method": call.name, "params": arguments });
        if let Ok(request) = serde_json::from_value::<BridgeRequest>(request) {
            return Ok(request);
        }
        match self.command_named(&call.name) {
            Some(id) => invoke(&id, call.arguments.clone()),
            None => Err(format!(
                "endue has no tool named {} that takes these arguments",
                call.name
            )),
        }
    }
}

/// cmd.invoke of `id` with `args`, under the `cmd:invoke` scope of that one command.
pub(crate) fn invoke(id: &str, args: Map<String, Value>) -> Result<BridgeRequest, String> {
    let scope = json!({ "permission": "cmd:invoke", "ids": [id] });
    let request = json!({ "id": 0, "method": "cmd.invoke",
        "params": { "id": id, "args": args, "scope": scope } });
    serde_json::from_value(request).map_err(|e| format!("endue cannot run {id}: {e}"))
}

impl Tools for Core {
    fn step(&self, call: &ToolCall) -> Option<BrainTurnTool> {
        let named = if call.name == DESK_RUN {
            call.arguments.get("command")?.as_str()?
        } else {
            call.name.as_str()
        };
        // A bridge method of the same name wins (ADR 0088): it is no hand-off to an app.
        if call.name != DESK_RUN && self.tool_request(call).is_ok_and(|r| !is_invoke(&r)) {
            return None;
        }
        let info = self.command(&self.command_named(named)?)?;
        let (id, title) = (call.call_id.clone(), Some(info.title));
        Some(call_step(id, info.id, info.provider, title))
    }

    fn acted(&self, call: &ToolCall) -> bool {
        self.changes(call)
    }

    fn run(&self, turn: &str, call: &ToolCall) -> (Value, bool) {
        if call.name == "echo" {
            return echo(call);
        }
        // A brain.say call that names no agent is Eris's (ADR 0089): she may use the desk's tools
        // (desk-tools, desk-run and the commands), never a bridge method on her own.
        let agent = call
            .agent_id
            .as_deref()
            .or_else(|| self.for_eris(call).then_some(ERIS));
        self.run_as(turn, agent.and_then(agent_caller), call)
    }

    fn shown(&self, turn: &str) -> Shown {
        self.answers_shown.take(turn)
    }

    fn ended(&self, turn: &str) {
        self.quick.forget(turn);
        self.acts.ended(turn);
        self.end_task(turn);
        self.end_turn_reads(turn);
        self.turn_stops.ended(turn);
        self.answers_shown.take(turn);
        self.turn_ended_for_clipboard(turn);
    }

    fn stop(&self, turn: &str) -> Option<Arc<std::sync::atomic::AtomicBool>> {
        Some(self.turn_stops.flag(turn))
    }

    /// Every failed turn is in the desk's log, channel `brain` (FT-01): the turn, the brain's mode,
    /// the reason and what the brain said. Never the person's line, never a token.
    fn failed(
        &self,
        turn: &str,
        mode: &BrainMode,
        reason: BrainTurnReason,
        why: Option<desk_brain::BrainFailure>,
    ) {
        let reason = serde_json::to_value(reason).unwrap_or(Value::Null);
        let mut fields = turn_fields(turn, mode, why);
        fields.insert("reason".to_owned(), reason.clone());
        let message = format!(
            "a turn to Eris failed: {}",
            reason.as_str().unwrap_or("failed")
        );
        self.append("brain", LogLevel::Warn, message, Some(fields));
    }

    /// The first turn of an outage is in the desk's log, channel `brain` (#1110): the chosen
    /// brain's mode, why it was out of reach and the brain that answers instead. Never the line.
    fn stood_in(
        &self,
        turn: &str,
        mode: &BrainMode,
        answering: desk_bridge::BrainName,
        why: Option<desk_brain::BrainFailure>,
    ) {
        let mut fields = turn_fields(turn, mode, why);
        let answering = serde_json::to_value(answering).unwrap_or(Value::Null);
        fields.insert("answering".to_owned(), answering.clone());
        let message = format!(
            "Eris's brain could not be reached: {} answers in its place",
            answering.as_str().unwrap_or("another brain")
        );
        self.append("brain", LogLevel::Warn, message, Some(fields));
    }

    fn session(&self, turn: &str, mode: &BrainMode, session: &str) {
        self.approvals().apps.enter(turn, mode, session);
    }

    fn session_closed(&self) {
        self.approvals().apps.close();
    }

    fn heard(&self, turn: &str, line: &str) {
        self.acts.line(turn, line);
        self.heard_line(turn, line);
        self.heard_pointing(line);
    }

    fn quick(&self, turn: &str, line: &str) -> bool {
        // A new turn of hers: what it does is one request, named after the line (ADR 0655).
        self.acts.begin(turn, line);
        self.quick_line(turn, line)
    }

    fn offer(
        &self,
        turn: &str,
        desk: Option<&BrainDesk>,
        line: &str,
    ) -> Option<Vec<ToolDefinition>> {
        Core::offer(self, turn, desk, line)
    }

    fn describe(&self, desk: &BrainDesk) -> String {
        let seen = self.front_seen(desk);
        crate::eris_front::render(desk, &|app| self.tool_names(app), seen.as_ref())
    }

    fn context(&self, line: &str) -> Option<TurnContext> {
        self.with_character(self.turn_context(line))
    }

    fn finished(&self, asked: &str, answered: &str, steps: Vec<MemoryStep>) {
        self.keep_turn(asked, answered, steps);
    }
}

/// The agent a brain.say call that names none runs as: Eris (ADR 0089).
pub(crate) const ERIS: &str = "eris";

impl Core {
    /// Run the brain's call `call` of turn `turn` as `caller`; none when it names no agent endue
    /// can use. A brain.run turn's calls all run as its caller (ED-16).
    pub(crate) fn run_as(
        &self,
        turn: &str,
        caller: Option<String>,
        call: &ToolCall,
    ) -> (Value, bool) {
        let Some(caller) = caller else {
            let anonymous = format!(
                "{} runs only for a tool call that names its agent; this one names none endue can use",
                call.name
            );
            let failed = error(ErrorCode::PermissionDenied, anonymous);
            return (json!({ "error": failed }), true);
        };
        let request = match self.tool_request(call) {
            Ok(request) => request,
            Err(unknown) => {
                return (
                    json!({ "error": error(ErrorCode::InvalidParams, unknown) }),
                    true,
                );
            }
        };
        if let Some(refused) = self.routine_gate(turn, &request) {
            return refused;
        }
        if is_invoke(&request) {
            let answered = self.invoke_for(turn, &caller, request);
            // What a routine's run got back is its own change (ADR 0501).
            self.mark_turn(turn, &answered.0);
            return answered;
        }
        match in_task(turn, || self.handle(&caller, request)) {
            (BridgeResponse::BridgeSuccess(ok), _) => (ok.result, false),
            (BridgeResponse::BridgeFailure(failure), denied) => {
                self.tool_error(&caller, failure.error, denied)
            }
        }
    }

    /// Whether a call that names no agent is one of the desk's tools, which Eris runs.
    fn for_eris(&self, call: &ToolCall) -> bool {
        call.name == DESK_TOOLS
            || call.name == DESK_RUN
            || call.name == DESK_REMEMBER
            || self
                .tool_request(call)
                .is_ok_and(|r| is_invoke(&r) && call.name != "cmd.invoke")
    }
}

fn is_invoke(request: &BridgeRequest) -> bool {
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

/// What the log keeps of a turn's brain: the turn, the brain's mode and what its call met (its
/// kind, and a refusal's status and code), never the brain's own words or the person's line.
fn turn_fields(
    turn: &str,
    mode: &BrainMode,
    why: Option<desk_brain::BrainFailure>,
) -> Map<String, Value> {
    let mut fields = Map::new();
    fields.insert("turn".to_owned(), json!(turn));
    let mode = match mode {
        BrainMode::Cloud => json!({ "mode": "cloud" }),
        BrainMode::Local { model } => json!({ "mode": "local", "model": model }),
    };
    fields.insert("brain".to_owned(), mode);
    if let Some(why) = why {
        let kind = match why {
            desk_brain::BrainFailure::Refused { status, error } => {
                fields.insert("status".to_owned(), json!(status));
                fields.insert("code".to_owned(), json!(error.code));
                "refused"
            }
            desk_brain::BrainFailure::Protocol(_) => "protocol",
            desk_brain::BrainFailure::Unreachable(_) => "unreachable",
        };
        fields.insert("kind".to_owned(), json!(kind));
    }
    fields
}

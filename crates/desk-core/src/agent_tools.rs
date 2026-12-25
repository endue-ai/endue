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

use std::sync::{Arc, Weak};

use desk_brain::{ToolCall, ToolDefinition, TurnContext};
use desk_bridge::{
    BrainDesk, BrainTurnReason, BrainTurnTool, BridgeError, BridgeRequest, ErrorCode, LogLevel,
    MemoryStep, read_request,
};
use serde_json::{Map, Value, json};

use crate::agent_tools_group::is_invoke;
use crate::agents::agent_caller;
use crate::answer_shown::Shown;
use crate::brain_timing::turn_fields;
use crate::conversation::{BrainMode, Limits, Tools};
use crate::conversation_tools::{GroupEvent, Led, call_step};
use crate::core_doing::Begun;
use crate::core_tools::{DESK_RUN, DESK_TOOLS};
use crate::eris_context::{DESK_REMEMBER, remember_request};
use crate::handler::{Core, error};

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
    pub(crate) fn tool_error(
        &self,
        caller: &str,
        failed: BridgeError,
        denied: bool,
    ) -> (Value, bool) {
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

    /// The bridge request a tool call makes: the bridge method it names, cmd.tools for desk-tools,
    /// or cmd.invoke of the command desk-run or the call's name names.
    pub(crate) fn tool_request(&self, call: &ToolCall) -> Result<BridgeRequest, String> {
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
        if let Ok(request) = read_request(request) {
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
        let args = match call.name.as_str() {
            DESK_RUN => call.arguments.get("args").and_then(Value::as_object),
            _ => Some(&call.arguments),
        };
        let title = Some(self.step_name(&info, args));
        Some(call_step(
            call.call_id.clone(),
            info.id,
            info.provider,
            title,
        ))
    }

    fn acted(&self, call: &ToolCall) -> bool {
        self.changes(call)
    }

    fn run(&self, turn: &str, call: &ToolCall) -> (Value, bool) {
        self.run_as(turn, self.caller_of(call), call)
    }

    fn together(&self, call: &ToolCall) -> Option<String> {
        self.together_key(call)
    }

    fn on_screen(&self, call: &ToolCall) -> bool {
        self.acts_on_screen(call)
    }

    fn leads<'c>(&'c self, turn: &'c str, call: &ToolCall) -> Option<Led<'c>> {
        self.leads_on(turn, call)
    }

    fn run_group(
        &self,
        turn: &str,
        calls: &[ToolCall],
        most: usize,
        on: &mut dyn FnMut(GroupEvent),
    ) {
        self.run_group_as(turn, calls, most, &|call| self.caller_of(call), on);
    }

    fn shown(&self, turn: &str) -> Shown {
        self.answers_shown.take(turn)
    }

    fn begun(&self, turn: &str, conversation: &str) {
        self.work.begun(turn, conversation);
    }

    fn work(&self, turn: &str) -> Option<desk_brain::WorkContext> {
        self.work_context(turn)
    }

    fn work_changed(&self, turn: &str) -> bool {
        self.work.news(turn)
    }

    fn holds(&self, turn: &str, bytes: usize) {
        self.work.is_held(turn, bytes);
    }

    fn keep(&self, turn: &str, text: &str, bytes: usize) -> Option<String> {
        self.keep_long(turn, text, bytes)
    }

    fn limits(&self, turn: &str) -> Limits {
        self.work_limits(turn)
    }

    fn waited(&self, turn: &str) -> std::time::Duration {
        self.work.waited(turn)
    }

    fn ended(&self, turn: &str) {
        self.quick.forget(turn);
        self.work.ended(turn);
        self.acts.ended(turn);
        self.end_task(turn);
        self.end_turn_reads(turn);
        self.turn_stops.ended(turn);
        self.answers_shown.take(turn);
        self.turn_ended_for_clipboard(turn);
        self.official_tools.ended(turn);
    }

    fn stop(&self, turn: &str) -> Option<Arc<std::sync::atomic::AtomicBool>> {
        Some(self.turn_stops.flag(turn))
    }

    fn done(&self, turn: &str) -> Option<Arc<std::sync::atomic::AtomicBool>> {
        Some(self.turn_stops.done_flag(turn))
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
        self.log_stood_in(turn, mode, answering, why);
    }

    fn stood_down(
        &self,
        turn: &str,
        mode: &BrainMode,
        asked: desk_bridge::BrainName,
        why: Option<desk_brain::BrainFailure>,
    ) {
        self.log_stood_down(turn, mode, asked, why);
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

    fn did(&self, turn: &str) -> Option<Begun> {
        self.quick.presses.begun(turn)
    }

    fn offer(
        &self,
        turn: &str,
        desk: Option<&BrainDesk>,
        line: &str,
    ) -> Option<Vec<ToolDefinition>> {
        // With the official apps the person's own words call for (ADR 0867), and the update or
        // removal of apps they asked for (ADR 0929).
        let tools = self.with_leads(Core::offer(self, turn, desk, line)?);
        Some(self.with_apps_asked(turn, self.with_candidates(turn, tools)))
    }

    fn describe(&self, desk: &BrainDesk) -> String {
        let seen = self.front_seen(desk);
        crate::eris_front::render(desk, &|app| self.tool_names(app), seen.as_ref())
    }

    fn context(&self, line: &str) -> Option<TurnContext> {
        let context = self.with_about(self.with_character(self.turn_context(line)));
        // The words of a spoken line the recogniser was unsure of (ADR 0876).
        self.with_unsure(line, context)
    }

    fn finished(&self, asked: &str, answered: &str, steps: Vec<MemoryStep>) {
        self.keep_turn(asked, answered, steps);
    }

    fn offers(&self, turn: &str) -> bool {
        // A line in a folder's conversation is offered its tools whatever it says (ADR 0892).
        self.offers_tools() && (self.works(turn) || !self.words_alone(turn))
    }

    fn judges(&self, turn: &str, line: &str) -> bool {
        self.judge(turn, line).is_some()
    }

    fn met(&self, turn: &str, line: &str, steps: &[MemoryStep], answer: &str) -> bool {
        Core::met(self, turn, line, steps, answer)
    }

    fn handed(&self, turn: &str, to: desk_bridge::BrainName) {
        self.log_handed(turn, to);
    }

    fn timed(&self, turn: &str, part: &str, took: std::time::Duration) {
        self.log_timed(turn, part, took);
    }

    fn took(&self, turn: &str, part: &str, took: &desk_brain::TurnUsage) {
        self.log_took(turn, part, took);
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
        let mut ran = None;
        let calls = std::slice::from_ref(call);
        self.run_group_as(turn, calls, 1, &|_| caller.clone(), &mut |event| {
            if let GroupEvent::Done(_, done) = event {
                ran = Some(done);
            }
        });
        let Some(done) = ran else {
            let stopped = "stopped before it ran".to_owned();
            return (
                json!({ "error": error(ErrorCode::Cancelled, stopped) }),
                true,
            );
        };
        // A call run alone leaves what it showed as its turn's latest, for `shown` (ADR 0760).
        self.answers_shown.answered(turn, &call.call_id, done.shown);
        (done.output, done.failed)
    }

    /// The caller a call runs as: the agent it names, or Eris for a call that names none and is
    /// one of the desk's tools (ADR 0089): desk-tools, desk-run and the commands, never a bridge
    /// method on her own.
    fn caller_of(&self, call: &ToolCall) -> Option<String> {
        let agent = call.agent_id.as_deref();
        let agent = agent.or_else(|| self.for_eris(call).then_some(ERIS));
        agent.and_then(agent_caller)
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

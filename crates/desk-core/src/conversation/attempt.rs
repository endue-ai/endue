//! One attempt at a conversation turn, including its tool calls.
use std::sync::Weak;

use desk_brain::{
    BrainErrorCode, ClientInfo, CreateSessionRequest, ToolResultRequest, TurnRequest,
};
use desk_bridge::{BrainTurnKind, BrainTurnTool};

use super::{Conversation, Held, State, Stop, lease_stop, stop};
use crate::agent_tools::echo;
use crate::conversation_sink::Sink;
use crate::desk_context::{self, Line};
use crate::eris_lines::MAX_STEPS;

impl Conversation {
    pub(super) fn attempt(
        &self,
        state: &mut State,
        sink: &mut Sink<'_>,
        held: &mut Held,
        line: Line<'_>,
    ) -> Result<(), Stop> {
        let session = match state.store.session_id() {
            Some(id) => id.to_owned(),
            None => {
                let request = CreateSessionRequest {
                    title: None,
                    client: ClientInfo {
                        name: "endue".to_owned(),
                        version: env!("CARGO_PKG_VERSION").to_owned(),
                    },
                };
                let session = self
                    .brain
                    .create_session(&request)
                    .map_err(|f| stop(state, f))?;
                sink.reached();
                state.store.set_session(Some(session.id.clone()));
                state.opened = false;
                session.id
            }
        };
        let lease = if state.opened {
            state.lease.ensure()
        } else {
            state
                .lease
                .acquire(&session, true)
                .map(|lease| lease.lease_id.clone())
        };
        let lease_id = lease.map_err(|e| lease_stop(state, e))?;
        state.opened = true;
        sink.reached();

        let routed = self.tools.get().and_then(Weak::upgrade);
        if let Some(tools) = &routed {
            tools.session(sink.turn, &self.options.mode, &session);
        }
        let said = line.desk.map(|desk| match &routed {
            Some(tools) => tools.describe(desk),
            None => desk_context::render(desk, &|_| Vec::new()),
        });
        let request = TurnRequest {
            lease_id: lease_id.clone(),
            message: desk_context::message(line.text, said),
            tools: routed.as_ref().and_then(|tools| tools.offer(line.desk)),
            tool_choice: None,
            context: crate::eris_context::reply_language(
                routed.as_ref().and_then(|tools| tools.context(line.text)),
                line.language,
            ),
        };
        self.brain
            .create_turn(&session, &request, &mut |event| held.on(sink, event))
            .map_err(|f| stop(state, f))?;
        // Eris's agentic loop: each call runs on the desk and its result goes back to the brain,
        // until the brain answers in words or the turn has made MAX_STEPS calls.
        let mut steps = 0;
        while let Some((turn_id, call)) = sink.pending.take() {
            if sink.stopped() {
                return Err(Stop::Stopped);
            }
            steps += 1;
            if steps > MAX_STEPS {
                return Err(Stop::TooMany);
            }
            let step = routed.as_ref().and_then(|tools| tools.step(&call));
            if let Some(tool) = &step {
                sink.step(BrainTurnKind::Tool, tool.clone());
            }
            let (output, failed) = routed
                .as_ref()
                .map_or_else(|| echo(&call), |tools| tools.run(sink.turn, &call));
            if let Some(tool) = step {
                let ok = Some(!failed);
                let message = failed.then(|| failure_line(&output)).flatten();
                sink.step(
                    BrainTurnKind::ToolResult,
                    BrainTurnTool {
                        ok,
                        message,
                        ..tool
                    },
                );
            }
            if sink.stopped() {
                return Err(Stop::Stopped);
            }
            let request = |lease_id| ToolResultRequest {
                lease_id,
                call_id: call.call_id.clone(),
                output: output.clone(),
                is_error: failed.then_some(true),
            };
            // A tool may wait for the person (a prompt, an approval) longer than the lease lasts:
            // its result then goes back under the lease acquired again, not by running the turn again.
            for again in [false, true] {
                let lease_id = state.lease.ensure().map_err(|e| lease_stop(state, e))?;
                match self.brain.submit_tool_result(
                    &session,
                    &turn_id,
                    &request(lease_id),
                    &mut |event| held.on(sink, event),
                ) {
                    Ok(_) => break,
                    Err(f) if !again && f.code() == Some(BrainErrorCode::LeaseExpired) => {
                        state.lease.refused(f);
                    }
                    Err(f) => return Err(stop(state, f)),
                }
            }
        }
        if sink.completed && !sink.failed {
            Ok(())
        } else {
            Err(Stop::Failed)
        }
    }
}

/// The first line of a failed call's error, for people (FT-06): at most 200 characters, never its
/// arguments or its result.
fn failure_line(output: &serde_json::Value) -> Option<String> {
    let error = output.get("error")?;
    let text = error
        .get("message")
        .and_then(|m| m.as_str())
        .or(error.as_str())?;
    let line = text.lines().map(str::trim).find(|l| !l.is_empty())?;
    Some(line.chars().take(200).collect())
}

//! A turn that ends with the words its last call brought: her check of the request (ADR 0993), or her last
//! act where she is asked for them with that (ADR 0991). The desk saw that the call bears them out, so the
//! model is not asked again: the conversation keeps the call, its result and the words, as if the model
//! had read the one and answered with the other. The next line then finds what was done and said,
//! whichever way the turn ended. It is kept here for every model, a program that has read it so far
//! included: Claude Code is told of the end with the next line (`claude_prompt::more`).

use desk_brain::{BrainFailure, Closes, StopReason, ToolResultRequest, TurnEvent};
use serde_json::Value;

use crate::LocalBrain;
use crate::events::{completed, delta};
use crate::store::{Waiting, invalid};
use crate::time::rfc3339;
use crate::{ollama, pictures};

impl LocalBrain {
    /// The desk asks the model for the words that end a turn with the calls `closes` names, in place of
    /// with its check alone.
    pub fn with_closes(mut self, closes: Closes) -> Self {
        self.closes = closes;
        self
    }

    /// The result `request` brings for the call that `waiting` waits for, as the model reads it.
    pub(crate) fn result(&self, waiting: &Waiting, request: &ToolResultRequest) -> Value {
        pictures::tool(
            &waiting.calls[waiting.results.len()].name,
            &request.output,
            request.is_error == Some(true),
            request.content.as_deref(),
            self.backend.images(),
        )
    }

    /// End turn `turn_id` with `words`, given with the call `request` is the result of. `false`, and
    /// nothing kept, while another call of the same answer still has to come back.
    pub(crate) fn ends_with(
        &self,
        (session_id, turn_id): (&str, &str),
        request: &ToolResultRequest,
        words: &str,
        on_event: &mut dyn FnMut(TurnEvent),
    ) -> Result<bool, BrainFailure> {
        if request.lease_id.is_empty() || request.call_id.is_empty() || words.trim().is_empty() {
            let why = "The end of a turn needs a lease, a call id and words.";
            return Err(invalid(why));
        }
        let ended = self.change(|state, now| {
            let stored = state.session_mut(session_id)?;
            let waiting = stored.waits_for(turn_id, request, now)?;
            if !waiting.last() {
                return Ok(false);
            }
            let messages = waiting.answered(self.result(waiting, request));
            stored.keep(messages);
            stored.end(ollama::assistant(words, &[]));
            stored.updated_at = rfc3339(now);
            Ok(true)
        })?;
        if ended {
            on_event(delta(turn_id, words));
            on_event(completed(turn_id, StopReason::EndTurn, None));
        }
        Ok(ended)
    }
}

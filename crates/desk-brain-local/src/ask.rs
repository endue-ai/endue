//! One request of a turn to the model: the conversation, what the turn adds to it and what it is told
//! beside it (`told`), made to fit the model's window (`room`, `window`). When the model still
//! refuses it as too long, what it holds is learned from that, and it is asked again with less.

use desk_brain::{BrainFailure, ToolCall, TurnEvent, TurnUsage};
use serde_json::Value;

use crate::LocalBrain;
use crate::events::{completed, delta, started, tool_call};
use crate::model::{Answer, Piece, Used};
use crate::ollama;
use crate::overflow;
use crate::room::When;
use crate::store::Waiting;
use crate::time::rfc3339;
use crate::told::{Rest, Told};
use crate::window::{self, tokens, total};

/// How often a request that was too long is asked again with less.
const AGAIN: usize = 3;

/// What a turn asks the model.
pub(crate) struct Asking<'a> {
    pub(crate) session: &'a str,
    pub(crate) turn: &'a str,
    /// What the turn adds to the conversation once the model has answered.
    pub(crate) next: &'a [Value],
    pub(crate) told: &'a Told,
    /// The turn's first request.
    pub(crate) first: bool,
    /// What it is told changed since the last one.
    pub(crate) fresh: bool,
    pub(crate) tools: &'a [Value],
    /// It must call one of them.
    pub(crate) required: bool,
}

/// The tokens some requests took: those of one part of a turn, or of what was made shorter after it.
#[derive(Default)]
pub(crate) struct Took {
    used: Used,
    /// The model did not count some of them.
    about: bool,
    /// Any was answered.
    any: bool,
}

impl Took {
    /// A request of `sent` bytes got `answer`.
    pub(crate) fn answered(&mut self, sent: usize, answer: &Answer) {
        let used = answer.used.unwrap_or_else(|| about(sent, answer));
        self.used.input = self.used.input.saturating_add(used.input);
        self.used.output = self.used.output.saturating_add(used.output);
        if let Some(cached) = used.cached {
            self.used.cached = Some(self.used.cached.unwrap_or(0).saturating_add(cached));
        }
        self.about |= answer.used.is_none();
        self.any = true;
    }

    /// None when no request was answered.
    pub(crate) fn usage(&self) -> Option<TurnUsage> {
        self.any.then(|| TurnUsage {
            input: self.used.input,
            output: self.used.output,
            cached: self.used.cached,
            about: self.about.then_some(true),
        })
    }
}

/// About what `answer` to `sent` bytes took, for a model that does not count.
fn about(sent: usize, answer: &Answer) -> Used {
    let calls = answer.calls.iter().map(|call| {
        let arguments = Value::Object(call.arguments.clone()).to_string();
        call.name.len() + arguments.len()
    });
    Used {
        input: tokens(sent),
        output: tokens(answer.text.len() + calls.sum::<usize>()),
        cached: None,
    }
}

impl LocalBrain {
    /// How many tokens one call holds, as far as it is known.
    pub(crate) fn window(&self) -> u64 {
        self.learned.window(self.backend.as_ref())
    }

    /// Ask the model, without holding the state, streaming its text as `text.delta`; the answer and
    /// the tokens it took.
    pub(crate) fn ask(
        &self,
        asking: &Asking<'_>,
        on_event: &mut dyn FnMut(TurnEvent),
    ) -> Result<(Answer, Option<TurnUsage>), BrainFailure> {
        let tools = total(asking.tools);
        let mut took = Took::default();
        let mut messages = self.fitted(asking, When::Full, &mut took)?;
        let (mut opened, mut said) = (!asking.first, false);
        let mut again = 0;
        loop {
            let sent = total(&messages) + tools;
            let answered = self.backend.chat(
                asking.tools,
                asking.required,
                &messages,
                &mut |piece| match piece {
                    Piece::Opened if opened => {}
                    Piece::Opened => {
                        opened = true;
                        on_event(started(asking.turn));
                    }
                    Piece::Text(text) => {
                        said = true;
                        on_event(delta(asking.turn, text));
                    }
                },
            );
            let failure = match answered {
                Ok(answer) => {
                    took.answered(sent, &answer);
                    return Ok((answer, took.usage()));
                }
                Err(failure) => failure,
            };
            // What she said already is not said twice, and a request no shorter is refused again.
            let stated = overflow::refused(&failure).filter(|_| !said && again < AGAIN);
            let Some(stated) = stated else {
                return Err(failure);
            };
            (self.learned).refused(self.backend.as_ref(), tokens(sent), stated);
            let less = self.fitted(asking, When::Refused, &mut took)?;
            if total(&less) >= total(&messages) {
                return Err(failure);
            }
            messages = less;
            again += 1;
        }
    }

    /// The messages of the request within the model's window, with room made for them in the kept
    /// conversation.
    fn fitted(
        &self,
        asking: &Asking<'_>,
        when: When,
        took: &mut Took,
    ) -> Result<Vec<Value>, BrainFailure> {
        let tools = total(asking.tools);
        let beside = self.beside(asking)? + tools;
        self.make_room(asking.session, asking.next, beside, when, took);
        let messages = self.messages(asking)?;
        Ok(window::fit(messages, tools, self.window()))
    }

    /// The conversation as this request sends it, before it is made to fit.
    fn messages(&self, asking: &Asking<'_>) -> Result<Vec<Value>, BrainFailure> {
        let kept = self.read(|state, _| Ok(state.session(asking.session)?.messages.clone()));
        let mut messages = kept?;
        messages.extend(asking.next.iter().cloned());
        let window = Some(self.window());
        Ok(match asking.first {
            true => asking.told.first(messages, window),
            false => asking.told.later(messages, window, asking.fresh),
        })
    }

    /// The bytes the request carries beside the conversation and its tools.
    fn beside(&self, asking: &Asking<'_>) -> Result<usize, BrainFailure> {
        let kept = self.read(|state, _| Ok(total(&state.session(asking.session)?.messages)))?;
        let sent = total(&self.messages(asking)?);
        Ok(sent.saturating_sub(kept + total(asking.next)))
    }

    /// Keep what the model answered and end this part of the turn: with the first tool call when
    /// it asked for tools, or every call when the client runs them together (ADR 0776), otherwise
    /// with its stop reason. `prefix` joins the conversation, and `rest` is what the turn goes on
    /// with.
    pub(crate) fn finish(
        &self,
        (session_id, turn_id): (&str, &str),
        prefix: Vec<Value>,
        (answer, usage): (Answer, Option<TurnUsage>),
        rest: Rest,
        on_event: &mut dyn FnMut(TurnEvent),
    ) -> Result<(), BrainFailure> {
        let out = self.change(|state, now| {
            let calls: Vec<ToolCall> = answer
                .calls
                .iter()
                .map(|call| ToolCall {
                    call_id: state.id("call"),
                    name: call.name.clone(),
                    arguments: call.arguments.clone(),
                    // The agent the person named for the model; with none, Desk runs only echo.
                    agent_id: self.agent.clone(),
                })
                .collect();
            let stored = state.session_mut(session_id)?;
            stored.keep(prefix);
            stored.updated_at = rfc3339(now);
            if calls.is_empty() {
                stored.end(ollama::assistant(&answer.text, &[]));
                return Ok(calls);
            }
            let out = calls[..if rest.together { calls.len() } else { 1 }].to_vec();
            stored.waiting = Some(Waiting {
                turn_id: turn_id.to_owned(),
                assistant: ollama::assistant(&answer.text, &answer.calls),
                calls,
                results: Vec::new(),
                rest,
                fresh: false,
            });
            Ok(out)
        })?;
        for call in out {
            on_event(tool_call(turn_id, call));
        }
        on_event(completed(turn_id, answer.stop, usage));
        Ok(())
    }
}

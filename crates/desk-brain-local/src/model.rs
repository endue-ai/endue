//! What answers a `LocalBrain`: a model on this machine (Ollama, `ollama.rs`) or the person's own
//! Claude Code (`claude.rs`, ADR 0109). The brain keeps the sessions, leases and the conversation in
//! Ollama's message form (`ollama::user`, `assistant`, `tool`) whatever answers; a model reads that
//! conversation and the turn's tools, also in Ollama's form, and answers text or tool calls.

use desk_brain::{BrainFailure, StopReason};
use serde_json::{Map, Value};

/// One tool invocation the model asked for.
#[derive(Debug, Clone, PartialEq)]
pub struct Call {
    pub name: String,
    pub arguments: Map<String, Value>,
}

/// What the model answered.
#[derive(Debug, Clone, PartialEq)]
pub struct Answer {
    pub text: String,
    pub calls: Vec<Call>,
    pub stop: StopReason,
    /// The tokens it took, when the model counts them.
    pub used: Option<Used>,
}

/// The tokens a call to the model took: all it was sent, also what it had read before, and what it
/// wrote. `cached` is how many of `input` came from the provider's cache, when it says (ADR 0972).
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct Used {
    pub input: u64,
    pub output: u64,
    pub cached: Option<u64>,
}

/// What a model hands over while it answers.
pub enum Piece<'a> {
    /// The model accepted the request; the answer follows.
    Opened,
    Text(&'a str),
}

/// A model a `LocalBrain` asks.
pub trait Model: Send + Sync {
    /// Answer the conversation `messages` with the `tools` offered (both in Ollama's form);
    /// `required` is a turn that must call one of them (`toolChoice`). Nothing reaches `on` before
    /// the model has accepted the request, so a refusal or an unreachable model leaves no trace in
    /// the turn.
    fn chat(
        &self,
        tools: &[Value],
        required: bool,
        messages: &[Value],
        on: &mut dyn FnMut(Piece<'_>),
    ) -> Result<Answer, BrainFailure>;

    /// A line for it begins (ADR 0982): have a connection open by the time it ends. Nobody waits for
    /// this or hears that it failed.
    fn ready(&self) {}

    /// Whether the model can answer now, without asking it anything: `Unreachable` when not.
    fn reachable(&self) -> Result<(), BrainFailure>;

    /// Where the model is, for people: Ollama's URL, or the Claude Code program.
    fn address(&self) -> String;

    /// Which model answers now, where that can change: what one of them proved to hold (ADR 0893)
    /// says nothing of another.
    fn name(&self) -> String {
        self.address()
    }

    /// Whether the model reads pictures: `images` on a message (ADR 0466). Not, unless it says so.
    fn images(&self) -> bool {
        false
    }

    /// How many tokens one call holds, what is sent and the answer together (ADR 0487). `None`:
    /// the model does not say, and it is taken to hold what most do until it refuses a request.
    fn window(&self) -> Option<u64> {
        None
    }
}

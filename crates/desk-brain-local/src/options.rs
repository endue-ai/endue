//! What a `LocalBrain` talks to and asks for: Ollama's address, the model, the tools it offers of
//! its own, and the agent the model speaks for.

use serde_json::Value;

/// The most tokens a call to Ollama holds unless told otherwise: its `num_ctx` (ADR 0487).
pub const DEFAULT_WINDOW: u64 = 8_192;

/// The window of Eris's brain on Ollama (ADR 1008). Her first request, with her rules and the desk's
/// tools, is some 22,000 tokens, which must fill no more than what may be sent (`window::SEND_SHARE`).
const ERIS_WINDOW: u64 = 32_768;
/// The same on a computer with the memory for it, so that long work is shortened later: what Ollama
/// advises for agents.
const ROOMY_WINDOW: u64 = 65_536;
/// The memory a computer has at least for `ROOMY_WINDOW`: at 64 thousand tokens a model of eight
/// billion parameters takes some 9 GB for them, beside its own 5.
const ROOMY: u64 = 32 * 1024 * 1024 * 1024;

/// How many tokens a call of Eris's brain on Ollama holds, on a computer with `memory` bytes; a model
/// that holds fewer keeps its own.
pub fn window_for(memory: Option<u64>) -> u64 {
    if memory.is_some_and(|bytes| bytes >= ROOMY) {
        ROOMY_WINDOW
    } else {
        ERIS_WINDOW
    }
}

/// Where Ollama listens unless told otherwise.
pub const DEFAULT_BASE_URL: &str = "http://127.0.0.1:11434";

/// Which Ollama to talk to and what to ask it for.
#[derive(Debug, Clone, PartialEq)]
pub struct LocalBrainOptions {
    /// Ollama's base URL, `http://127.0.0.1:11434` by default.
    pub base_url: String,
    /// The model every turn uses, for example `llama3.2`. It must already be pulled.
    pub model: String,
    /// Tool definitions offered to the model, in Ollama's format. Without any, it calls no tools.
    pub tools: Vec<Value>,
    /// The agent the model's tool calls speak for (`ToolCall.agentId`): Desk runs them as
    /// `agent:<id>`, capped by `agents.<id>.allow` in init.yaml (ADR 0072, 0088). Without one,
    /// Desk runs only echo for it.
    pub agent: Option<String>,
    /// The most tokens one call holds, sent as Ollama's `num_ctx`; a model with a shorter context
    /// holds its own (ADR 0487). `DEFAULT_WINDOW` by default.
    pub window: u64,
}

impl LocalBrainOptions {
    pub fn new(model: impl Into<String>) -> Self {
        Self {
            base_url: DEFAULT_BASE_URL.to_owned(),
            model: model.into(),
            tools: Vec::new(),
            agent: None,
            window: DEFAULT_WINDOW,
        }
    }

    /// Hold at most `tokens` in one call (at least 1,024).
    pub fn with_window(mut self, tokens: u64) -> Self {
        self.window = tokens.max(1_024);
        self
    }

    pub fn with_base_url(mut self, base_url: impl Into<String>) -> Self {
        self.base_url = base_url.into();
        self
    }

    pub fn with_tools(mut self, tools: Vec<Value>) -> Self {
        self.tools = tools;
        self
    }

    /// Speak for the agent `id` (`local`, say), so the desk runs the model's tool calls as it.
    pub fn with_agent(mut self, id: impl Into<String>) -> Self {
        self.agent = Some(id.into());
        self
    }

    /// An agent id is what `ToolCall.agentId` takes: a letter or digit, then up to 121 letters,
    /// digits, `_`, `.` or `-`.
    pub(crate) fn check_agent(&self) -> Result<(), String> {
        let Some(id) = &self.agent else {
            return Ok(());
        };
        let mut chars = id.chars();
        let first = chars.next().is_some_and(|c| c.is_ascii_alphanumeric());
        let rest = chars.all(|c| c.is_ascii_alphanumeric() || matches!(c, '_' | '.' | '-'));
        if first && rest && id.len() <= 122 {
            Ok(())
        } else {
            Err(format!("{id} is not an agent id"))
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_computer_with_the_memory_for_it_holds_more() {
        const GIB: u64 = 1024 * 1024 * 1024;
        for (memory, window) in [
            (None, ERIS_WINDOW),
            (Some(8 * GIB), ERIS_WINDOW),
            (Some(32 * GIB - 1), ERIS_WINDOW),
            (Some(32 * GIB), ROOMY_WINDOW),
            (Some(64 * GIB), ROOMY_WINDOW),
        ] {
            assert_eq!(window_for(memory), window, "{memory:?}");
        }
    }
}

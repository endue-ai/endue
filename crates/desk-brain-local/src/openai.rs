//! An OpenAI-compatible server as a `Model` (#1410): LM Studio, llama.cpp's `llama-server`, vLLM or
//! MLX on this computer, or a service the person holds a key for (OpenRouter, OpenAI, Gemini, Groq).
//! Chat completions at `{url}/chat/completions`, streamed; the models at `{url}/models`. http and
//! https go through desk-brain-endue's transport. The key is asked of its source for each request,
//! sent as a bearer token and never kept, logged or put in a failure. Whatever keeps this server from
//! answering a turn is `Unreachable`, so the turn goes on to the next brain (`openai_wire::refusal`).

use std::sync::{Mutex, MutexGuard};
use std::time::{Duration, Instant};

use desk_brain::BrainFailure;
use desk_brain_endue::http::{Endpoint, Response, lost, send};
use serde_json::{Value, json};

use crate::forced::{Forced, Unanswered};
use crate::model::{Answer, Model, Piece};
use crate::openai_options::{KeySource, OpenAiOptions, Refusals};
use crate::openai_wire::{self as wire, without_key};
use crate::prompt_cache;

/// How long the server's model list is kept once it answered, and how long nobody asks what it says
/// of a window once it did not.
const LIST_KEPT: Duration = Duration::from_secs(60);
/// The tool Check asks the model to call.
const CHECK_TOOL: &str = "desk_check";

/// What Check found (Settings › Brain): whether the model answered, how long the check took, the
/// models the server lists and whether this one is among them, whether it called a tool when
/// asked (`None` when that was not learned), its window, and why it did not answer.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Checked {
    pub ok: bool,
    pub ms: u64,
    pub models: Vec<String>,
    pub listed: bool,
    pub tools: Option<bool>,
    pub window: Option<u64>,
    pub error: Option<String>,
}

/// A model on an OpenAI-compatible server.
pub struct OpenAiCompatible {
    endpoint: Endpoint,
    model: String,
    window: Option<u64>,
    images: bool,
    cache: bool,
    effort: Option<String>,
    key: Option<KeySource>,
    refusals: Option<Refusals>,
    forced: Forced,
    /// The server's model list (each entry as it came) and when it was read.
    listed: Mutex<Option<(Instant, Vec<Value>)>>,
    /// When it was last asked for and did not come.
    missed: Mutex<Option<Instant>>,
}

impl OpenAiCompatible {
    pub fn new(options: OpenAiOptions) -> Result<Self, String> {
        if options.model.is_empty() {
            return Err("the connection names no model".to_owned());
        }
        Ok(Self {
            endpoint: Endpoint::parse(&options.url)?,
            model: options.model,
            window: options.window,
            images: options.images,
            cache: options.cache,
            effort: options.effort,
            key: options.key,
            refusals: options.refusals,
            forced: Forced::default(),
            listed: Mutex::new(None),
            missed: Mutex::new(None),
        })
    }

    /// Whether the server is this computer (`localhost` or a loopback address).
    pub fn on_this_computer(&self) -> bool {
        self.endpoint.is_loopback()
    }

    /// The ids of the models the server lists.
    pub fn models(&self) -> Result<Vec<String>, BrainFailure> {
        Ok(ids(&self.listing()?))
    }

    /// Ask the server whether it answers, which models it lists, and whether the model calls a tool
    /// when asked to (one small required tool). A model that refuses tools is asked once more
    /// without them, to tell "answers in words only" from "does not answer".
    pub fn check(&self) -> Checked {
        let started = Instant::now();
        let mut checked = Checked::default();
        self.forget();
        match self.listing() {
            Ok(entries) => {
                checked.models = ids(&entries);
                checked.listed = checked.models.contains(&self.model);
                checked.window = self.window.or_else(|| window_of(&entries, &self.model));
            }
            Err(failure) => {
                checked.error = Some(said(&failure));
                checked.ms = millis(started);
                return checked;
            }
        }
        let tool = json!({ "type": "function", "function": {
            "name": CHECK_TOOL,
            "description": "Say that the desk's check reached you.",
            "parameters": { "type": "object", "properties": { "ok": { "type": "boolean" } },
                            "required": ["ok"] } } });
        let messages = [
            json!({ "role": "system", "content": format!("Call {CHECK_TOOL} with ok set to true.") }),
            json!({ "role": "user", "content": "Check." }),
        ];
        match self.chat(&[tool], true, &messages, &mut |_| {}) {
            Ok(answer) => {
                checked.ok = true;
                checked.tools = Some(answer.calls.iter().any(|c| c.name == CHECK_TOOL));
            }
            Err(with_tools) => match self.chat(&[], false, &messages[1..], &mut |_| {}) {
                Ok(_) => {
                    checked.ok = true;
                    checked.tools = Some(false);
                    checked.error = Some(said(&with_tools));
                }
                Err(_) => checked.error = Some(said(&with_tools)),
            },
        }
        checked.ms = millis(started);
        checked
    }

    fn key(&self) -> Option<String> {
        let key = self.key.as_ref().and_then(|source| source())?;
        let key = key.trim().to_owned();
        (!key.is_empty()).then_some(key)
    }

    /// One request; a server out of reach is `Unreachable`, named by its address only. One whose
    /// connection closed before any answer is asked once more: that is how a kept connection ends
    /// (ADR 0981), and asking a model twice does nothing twice.
    fn request(
        &self,
        method: &str,
        path: &str,
        body: Option<&Value>,
        key: Option<&str>,
    ) -> Result<Response, BrainFailure> {
        let ask = || send(&self.endpoint, key, method, path, body);
        let answered = ask().or_else(|e| if lost(&e) { ask() } else { Err(e) });
        answered.map_err(|e| {
            let error = without_key(&e.to_string(), key);
            self.named(BrainFailure::Unreachable(format!(
                "cannot be reached: {error}"
            )))
        })
    }

    /// One chat request: its answer as it begins, or why there is none.
    fn asked(&self, body: &Value, key: Option<&str>) -> Result<Response, Unanswered> {
        let sent = self.request("POST", "/chat/completions", Some(body), key);
        let response = sent.map_err(Unanswered::other)?;
        let status = response.status;
        if status < 300 {
            return Ok(response);
        }
        let text = response.text().unwrap_or_default();
        if let Some(own) = self.refusals.as_ref().and_then(|read| read(status, &text)) {
            return Err(Unanswered::other(own));
        }
        let why = self.named(wire::refusal(status, &text, key));
        Err(Unanswered::refused(status, &text, why))
    }

    fn listed(&self) -> MutexGuard<'_, Option<(Instant, Vec<Value>)>> {
        self.listed.lock().unwrap_or_else(|p| p.into_inner())
    }

    /// The server's model list, kept for `LIST_KEPT` once it answered; never kept when it did not.
    /// Whoever reads the one kept before does not wait for the server.
    fn listing(&self) -> Result<Vec<Value>, BrainFailure> {
        if let Some((at, entries)) = self.listed().as_ref()
            && at.elapsed() < LIST_KEPT
        {
            return Ok(entries.clone());
        }
        let list = self.list();
        match &list {
            Ok(entries) => *self.listed() = Some((Instant::now(), entries.clone())),
            Err(_) => *self.missed.lock().unwrap_or_else(|p| p.into_inner()) = Some(Instant::now()),
        }
        list
    }

    /// The model list as the server gives it now.
    fn list(&self) -> Result<Vec<Value>, BrainFailure> {
        let key = self.key();
        let response = self.request("GET", "/models", None, key.as_deref())?;
        let status = response.status;
        if status >= 300 {
            let text = response.text().unwrap_or_default();
            return Err(self.named(wire::refusal(status, &text, key.as_deref())));
        }
        let body = response
            .json()
            .map_err(|e| self.named(BrainFailure::Protocol(format!("the model list: {e}"))))?;
        let entries = body["data"]
            .as_array()
            .or_else(|| body["models"].as_array());
        Ok(entries.cloned().unwrap_or_default())
    }

    fn forget(&self) {
        *self.listed() = None;
    }

    /// A failure with the server's address in front, so the log says which connection it was.
    fn named(&self, failure: BrainFailure) -> BrainFailure {
        let at = self.endpoint.url();
        match failure {
            BrainFailure::Unreachable(why) => BrainFailure::Unreachable(format!("{at}: {why}")),
            BrainFailure::Protocol(why) => BrainFailure::Protocol(format!("{at}: {why}")),
            refused => refused,
        }
    }
}

impl Model for OpenAiCompatible {
    fn chat(
        &self,
        tools: &[Value],
        required: bool,
        messages: &[Value],
        on: &mut dyn FnMut(Piece<'_>),
    ) -> Result<Answer, BrainFailure> {
        let mut body = json!({
            "model": self.model,
            "messages": wire::messages(messages, self.images),
            "stream": true,
        });
        if !tools.is_empty() {
            body["tools"] = Value::from(tools.to_vec());
        }
        if let Some(effort) = &self.effort {
            // Nobody reads the thoughts themselves, so the answer need not wait for their words.
            body["reasoning"] = json!({ "effort": effort, "exclude": true });
        }
        if self.cache {
            prompt_cache::ask(&mut body, messages, self.images);
        }
        let key = self.key();
        let ask = |body: &Value| self.asked(body, key.as_deref());
        let response = (self.forced).ask(&mut body, required && !tools.is_empty(), ask)?;
        wire::read(response, on).map_err(|f| self.named(f))
    }

    /// The connection its models are listed on serves the next request. One that listed them within
    /// the minute is still open.
    fn ready(&self) {
        drop(self.listing());
    }

    /// The server lists its models: it can answer now. A list is kept a minute, so a turn does not
    /// ask twice.
    fn reachable(&self) -> Result<(), BrainFailure> {
        self.listing().map(drop)
    }

    fn address(&self) -> String {
        self.endpoint.url()
    }

    fn images(&self) -> bool {
        self.images
    }

    /// The window the person set, else what the server's list says of the model, else none. A list
    /// read before will do, however old: no request waits for a new one to learn how much it holds.
    /// Nor does one wait for a list that did not come within the last minute.
    fn window(&self) -> Option<u64> {
        self.window.or_else(|| {
            if let Some((_, entries)) = self.listed().as_ref() {
                return window_of(entries, &self.model);
            }
            let missed = *self.missed.lock().unwrap_or_else(|p| p.into_inner());
            if missed.is_some_and(|at| at.elapsed() < LIST_KEPT) {
                return None;
            }
            window_of(&self.listing().ok()?, &self.model)
        })
    }
}

fn ids(entries: &[Value]) -> Vec<String> {
    entries
        .iter()
        .filter_map(|entry| entry["id"].as_str().or(entry["name"].as_str()))
        .map(str::to_owned)
        .collect()
}

/// What the list says of `model`'s context: OpenRouter's and Groq's `context_length` or
/// `context_window`, LM Studio's `max_context_length`, vLLM's `max_model_len`.
fn window_of(entries: &[Value], model: &str) -> Option<u64> {
    let entry = entries
        .iter()
        .find(|entry| entry["id"].as_str() == Some(model))?;
    [
        "context_length",
        "max_context_length",
        "context_window",
        "max_model_len",
    ]
    .into_iter()
    .find_map(|key| entry[key].as_u64())
}

fn said(failure: &BrainFailure) -> String {
    match failure {
        BrainFailure::Unreachable(why) | BrainFailure::Protocol(why) => why.clone(),
        BrainFailure::Refused { error, .. } => error.message.clone(),
    }
}

fn millis(started: Instant) -> u64 {
    u64::try_from(started.elapsed().as_millis()).unwrap_or(u64::MAX)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_list_read_before_says_the_window_however_old_it_is() {
        // Nobody listens there: a request that waited for a newer list would learn nothing.
        let options = OpenAiOptions::new("http://127.0.0.1:1/v1", "lab-model");
        let model = OpenAiCompatible::new(options).unwrap();
        let long_ago = Instant::now().checked_sub(LIST_KEPT * 2).unwrap();
        let entries = |window: u64| vec![json!({ "id": "lab-model", "context_length": window })];
        *model.listed() = Some((long_ago, entries(4096)));
        assert_eq!(model.window(), Some(4096));
        assert!(model.reachable().is_err(), "whether it answers is asked");
        assert_eq!(model.window(), Some(4096));
        *model.listed() = Some((long_ago, Vec::new()));
        assert_eq!(model.window(), None);
        model.forget();
        assert_eq!(model.window(), None);
    }
}

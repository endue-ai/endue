//! An OpenAI-compatible server as a `Model` (#1410): LM Studio, llama.cpp's `llama-server`, vLLM or
//! MLX on this computer, or a service the person holds a key for (OpenRouter, OpenAI, Gemini, Groq).
//! Chat completions at `{url}/chat/completions`, streamed; the models at `{url}/models`. http and
//! https go through desk-brain-endue's transport. The key is asked of its source for each request,
//! sent as a bearer token and never kept, logged or put in a failure. Whatever keeps this server from
//! answering a turn is `Unreachable`, so the turn goes on to the next brain (`openai_wire::refusal`).

use std::fmt;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use desk_brain::BrainFailure;
use desk_brain_endue::http::{Endpoint, Response, send};
use serde_json::{Value, json};

use crate::model::{Answer, Model, Piece};
use crate::openai_wire::{self as wire, without_key};

/// Where the key comes from, asked for each request (the OS keychain, in the desk).
pub type KeySource = Arc<dyn Fn() -> Option<String> + Send + Sync>;

/// How long the server's model list is kept once it answered.
const LIST_KEPT: Duration = Duration::from_secs(60);
/// The tool Check asks the model to call.
const CHECK_TOOL: &str = "desk_check";

/// What an OpenAI-compatible connection is: its address (with `/v1`), its model, the window the
/// person set, whether the model reads pictures, and where its key comes from.
#[derive(Clone)]
pub struct OpenAiOptions {
    pub url: String,
    pub model: String,
    pub window: Option<u64>,
    pub images: bool,
    key: Option<KeySource>,
}

impl OpenAiOptions {
    pub fn new(url: &str, model: &str) -> Self {
        Self {
            url: url.trim().to_owned(),
            model: model.trim().to_owned(),
            window: None,
            images: false,
            key: None,
        }
    }

    /// How many tokens one call holds, as the person set it; otherwise what `/models` says.
    pub fn with_window(mut self, tokens: u64) -> Self {
        self.window = Some(tokens);
        self
    }

    /// Whether the model reads pictures; not unless set.
    pub fn with_images(mut self, images: bool) -> Self {
        self.images = images;
        self
    }

    /// The key's source, asked for each request; `None` or an empty key sends none.
    pub fn with_key(mut self, key: impl Fn() -> Option<String> + Send + Sync + 'static) -> Self {
        self.key = Some(Arc::new(key));
        self
    }
}

impl fmt::Debug for OpenAiOptions {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("OpenAiOptions")
            .field("url", &self.url)
            .field("model", &self.model)
            .field("window", &self.window)
            .field("images", &self.images)
            .field("key", &self.key.as_ref().map(|_| "(kept apart)"))
            .finish()
    }
}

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
    key: Option<KeySource>,
    /// The server's model list (each entry as it came) and when it was read.
    listed: Mutex<Option<(Instant, Vec<Value>)>>,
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
            key: options.key,
            listed: Mutex::new(None),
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

    /// One request; a server out of reach is `Unreachable`, named by its address only.
    fn request(
        &self,
        method: &str,
        path: &str,
        body: Option<&Value>,
        key: Option<&str>,
    ) -> Result<Response, BrainFailure> {
        send(&self.endpoint, key, method, path, body).map_err(|e| {
            let error = without_key(&e.to_string(), key);
            self.named(BrainFailure::Unreachable(format!(
                "cannot be reached: {error}"
            )))
        })
    }

    /// The server's model list, kept for `LIST_KEPT` once it answered; never kept when it did not.
    fn listing(&self) -> Result<Vec<Value>, BrainFailure> {
        let mut listed = self.listed.lock().unwrap_or_else(|p| p.into_inner());
        if let Some((at, entries)) = listed.as_ref()
            && at.elapsed() < LIST_KEPT
        {
            return Ok(entries.clone());
        }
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
            .or_else(|| body["models"].as_array())
            .cloned()
            .unwrap_or_default();
        *listed = Some((Instant::now(), entries.clone()));
        Ok(entries)
    }

    fn forget(&self) {
        *self.listed.lock().unwrap_or_else(|p| p.into_inner()) = None;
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
            if required {
                body["tool_choice"] = json!("required");
            }
        }
        let key = self.key();
        let response = self.request("POST", "/chat/completions", Some(&body), key.as_deref())?;
        if response.status >= 300 {
            let status = response.status;
            let text = response.text().unwrap_or_default();
            return Err(self.named(wire::refusal(status, &text, key.as_deref())));
        }
        wire::read(response, on).map_err(|f| self.named(f))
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

    /// The window the person set, else what the server's list says of the model, else none.
    fn window(&self) -> Option<u64> {
        self.window.or_else(|| {
            let entries = self.listing().ok()?;
            window_of(&entries, &self.model)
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

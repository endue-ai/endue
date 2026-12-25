//! One question to a model of Ollama outside any conversation, answered as JSON (ADR 1008): in the shape
//! of a schema, without thinking first, the same answer to the same question. `stop` ends it at once and
//! closes the connection, so that Ollama drops the work as well.

use std::cell::Cell;
use std::io;
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;

use desk_brain::BrainFailure;
use desk_brain_endue::http::{Endpoint, Response, send_until};
use serde::Deserialize;
use serde_json::{Value, json};

use crate::ollama::{error_message, get, pick, unreachable};

/// The most tokens a question holds with its answer. What a model holds more takes memory for nothing.
const WINDOW: u64 = 8_192;
/// How long the model stays in memory after a question, so that the next one finds it there.
const KEPT: &str = "2m";
/// How long an answer may take to begin: the first question loads the model from the disk.
const LOAD_WAIT: Duration = Duration::from_secs(180);
/// After how many questions it is looked again how much memory the model takes.
const LOOK_EVERY: u32 = 4;

/// A model of Ollama that is asked one question at a time.
pub struct OllamaOnce {
    endpoint: Endpoint,
    model: String,
    stop: Arc<AtomicBool>,
    /// What the model holds where somebody else keeps it in memory: asked for less, Ollama would load
    /// it again, and for them once more.
    theirs: Option<u64>,
    /// How many questions the model was asked since it is in memory, and how much of it it took after
    /// the first.
    grows: Cell<(u32, Option<u64>)>,
}

/// Why a question has no answer.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Unanswered {
    /// `stop` was set.
    Stopped,
    /// Ollama does not answer, or does not hold the model.
    Unreachable(String),
    /// What it answered is not the JSON it was asked for.
    Unread(String),
}

/// A model Ollama holds.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Held {
    pub name: String,
    /// The digest of its files: another one is another model, whatever the name says.
    pub digest: String,
}

impl OllamaOnce {
    /// `model` of the Ollama at `base_url`, which must be a plain http address.
    pub fn new(base_url: &str, model: &str, stop: Arc<AtomicBool>) -> Result<Self, String> {
        let endpoint = Endpoint::parse(base_url)?;
        if endpoint.is_secure() {
            return Err("Ollama is asked over plain http".to_owned());
        }
        let mut once = Self {
            endpoint,
            model: model.to_owned(),
            stop,
            theirs: None,
            grows: Cell::default(),
        };
        let theirs = once.in_memory();
        once.theirs = theirs.map(|model| model["context_length"].as_u64().unwrap_or(WINDOW));
        Ok(once)
    }

    /// Whether the model runs on this computer.
    pub fn is_here(&self) -> bool {
        self.endpoint.is_loopback()
    }

    /// The answer to `user` under `system`, in the shape of `schema` and at most `most` tokens long.
    pub fn ask(
        &self,
        system: &str,
        user: &str,
        schema: &Value,
        most: u32,
    ) -> Result<Value, Unanswered> {
        let body = json!({
            "model": self.model,
            "messages": [
                { "role": "system", "content": system },
                { "role": "user", "content": user },
            ],
            "stream": true,
            "think": false,
            "format": schema,
            "keep_alive": KEPT,
            "options": {
                "num_ctx": self.theirs.unwrap_or(WINDOW).max(WINDOW),
                "num_predict": most,
                "temperature": 0,
            },
        });
        self.keep_small();
        let response = self.post("/api/chat", &body)?;
        let status = response.status;
        if status >= 300 {
            let text = response.text().map_err(|e| self.lost(e))?;
            let why = error_message(status, &text);
            return Err(Unanswered::Unreachable(format!("Ollama: {why}")));
        }
        let mut answer = String::new();
        for line in response.lines() {
            let line = line.map_err(|e| self.lost(e))?;
            let chunk: Chunk =
                serde_json::from_str(&line).map_err(|e| Unanswered::Unread(e.to_string()))?;
            if let Some(why) = chunk.error {
                return Err(Unanswered::Unreachable(format!("Ollama: {why}")));
            }
            answer.push_str(&chunk.message.unwrap_or_default().content);
            if chunk.done {
                if chunk.done_reason.as_deref() == Some("length") {
                    return Err(Unanswered::Unread("the answer is too long".to_owned()));
                }
                return read(&answer);
            }
        }
        Err(Unanswered::Unreachable(
            "Ollama's stream ended before the answer did".to_owned(),
        ))
    }

    /// Let the model go from memory, unless it was there before the first question.
    pub fn let_go(&self) {
        if self.theirs.is_none() {
            let body = json!({ "model": self.model, "messages": [], "keep_alive": 0 });
            // It goes by itself too, a little later.
            let _ = crate::ollama::post(&self.endpoint, "/api/chat", &body);
        }
    }

    /// Let the model go once it takes half as much memory again as it did at first, and the next
    /// question loads it anew: one of Ollama's engines (MLX) keeps every question for when it comes
    /// again, and grew from 8 to 30 GB over 240 of them. None here comes twice.
    fn keep_small(&self) {
        let (asked, first) = self.grows.get();
        self.grows.set((asked.saturating_add(1), first));
        if self.theirs.is_some() || asked % LOOK_EVERY != 1 {
            return;
        }
        let Some(now) = self.in_memory().and_then(|model| model["size"].as_u64()) else {
            return;
        };
        let first = first.unwrap_or(now);
        self.grows.set((asked.saturating_add(1), Some(first)));
        if now > first.saturating_add(first / 2) {
            self.let_go();
            self.grows.set((1, None));
        }
    }

    /// What Ollama says of the model where it is in memory by now.
    fn in_memory(&self) -> Option<Value> {
        let running = get(&self.endpoint, "/api/ps").ok()?.json().ok()?;
        let models: Vec<&Value> = running["models"].as_array()?.iter().collect();
        let names: Vec<String> = models.iter().filter_map(|m| name(m)).collect();
        let picked = pick(&self.model, &names)?;
        let model = models.iter().find(|m| name(m).as_ref() == Some(&picked))?;
        Some((*model).clone())
    }

    fn post(&self, path: &str, body: &Value) -> Result<Response, Unanswered> {
        let sent = send_until(
            &self.endpoint,
            "POST",
            path,
            Some(body),
            LOAD_WAIT,
            &self.stop,
        );
        sent.map_err(|e| self.lost(e))
    }

    fn lost(&self, error: io::Error) -> Unanswered {
        if self.stop.load(Ordering::SeqCst) {
            Unanswered::Stopped
        } else {
            Unanswered::Unreachable(format!("Ollama: {error}"))
        }
    }
}

/// The models the Ollama at `base_url` holds, in its order.
pub fn held(base_url: &str) -> Result<Vec<Held>, BrainFailure> {
    let endpoint = Endpoint::parse(base_url).map_err(BrainFailure::Unreachable)?;
    let listed = get(&endpoint, "/api/tags").map_err(unreachable)?;
    let listed = listed.json().map_err(unreachable)?;
    let models = listed["models"].as_array().into_iter().flatten();
    let held = |model: &Value| {
        Some(Held {
            name: name(model)?,
            digest: model["digest"].as_str()?.to_owned(),
        })
    };
    Ok(models.filter_map(held).collect())
}

fn name(model: &Value) -> Option<String> {
    let name = model["name"].as_str().or(model["model"].as_str())?;
    Some(name.to_owned())
}

/// The JSON object in what a model said: some put it between fences or say a word before it, whatever
/// they are asked.
fn read(answer: &str) -> Result<Value, Unanswered> {
    let object = answer
        .find('{')
        .zip(answer.rfind('}'))
        .and_then(|(from, to)| answer.get(from..=to))
        .ok_or_else(|| Unanswered::Unread("no JSON".to_owned()))?;
    serde_json::from_str(object).map_err(|e| Unanswered::Unread(e.to_string()))
}

/// One line of Ollama's stream.
#[derive(Deserialize)]
struct Chunk {
    #[serde(default)]
    message: Option<Said>,
    #[serde(default)]
    done: bool,
    #[serde(default)]
    done_reason: Option<String>,
    #[serde(default)]
    error: Option<String>,
}

#[derive(Default, Deserialize)]
struct Said {
    #[serde(default)]
    content: String,
}

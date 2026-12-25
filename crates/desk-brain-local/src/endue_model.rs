//! endue AI's models as Eris's brain (ADR 0884, amending FT-01's words-only Eris): the desk runs
//! her loop with its own tools, and each step asks endue AI's model API, OpenAI-compatible at
//! `/api/v1/llm`, with the person's endue ID token, read for each request and never kept. The model
//! is the runtime's `brain.endue-model`, which the core hands over each turn (`model_setter`).
//! The desk and its errands ask through this one client (`just eval-eris endue-ai`), so what is
//! measured is what a person gets.
//! What endue AI refuses (signed out, a plan without its models, a model not on the plan, no
//! credits) is an `Unavailable` reason the desk can say; anything else that keeps it from answering
//! is plain `Unreachable`, so the turn goes on to the next brain. A token endue AI refuses is
//! renewed once, as endue.ai does after a 401, before the turn says the person is signed out.

use std::sync::{Arc, Mutex, RwLock};

use desk_brain::{BrainFailure, Unavailable};
use serde_json::Value;

use crate::model::{Answer, Model, Piece};
use crate::openai::OpenAiCompatible;
use crate::openai_options::OpenAiOptions;

/// Where endue AI's model API is, under endue AI's address.
pub const ENDUE_MODEL_API: &str = "/api/v1/llm";

type Token = Arc<dyn Fn() -> Option<String> + Send + Sync>;
type Renew = Arc<dyn Fn(&str) -> Option<String> + Send + Sync>;

/// endue AI's models, asked as the model in force.
pub struct EndueModel {
    url: String,
    token: Token,
    renew: Option<Renew>,
    effort: Option<String>,
    model: Arc<RwLock<String>>,
    /// The client of the model last asked, made again when the model changes.
    made: Mutex<Option<(String, Arc<OpenAiCompatible>)>>,
}

impl EndueModel {
    /// endue AI at `base` (its address), asked as `model` until a turn names another
    /// (`model_setter`), with the token `token` reads at each request.
    pub fn new(
        base: &str,
        model: &str,
        token: impl Fn() -> Option<String> + Send + Sync + 'static,
    ) -> Self {
        Self {
            url: format!("{}{ENDUE_MODEL_API}", base.trim_end_matches('/')),
            token: Arc::new(token),
            renew: None,
            effort: None,
            model: Arc::new(RwLock::new(model.to_owned())),
            made: Mutex::default(),
        }
    }

    /// How a token endue AI refused is renewed: the new one, or none when there is no other.
    pub fn with_renew(
        mut self,
        renew: impl Fn(&str) -> Option<String> + Send + Sync + 'static,
    ) -> Self {
        self.renew = Some(Arc::new(renew));
        self
    }

    /// How hard Anthropic's models think before each step (`low` to `max`); without one, and for any
    /// other model, the model's own. One for every step, since a change drops what the provider kept.
    pub fn with_effort(mut self, effort: impl Into<String>) -> Self {
        self.effort = Some(effort.into());
        self
    }

    /// What the core calls each turn with the model the runtime's setting names.
    pub fn model_setter(&self) -> Arc<dyn Fn(&str) + Send + Sync> {
        let model = Arc::clone(&self.model);
        Arc::new(move |name: &str| {
            *model.write().unwrap_or_else(|p| p.into_inner()) = name.to_owned();
        })
    }

    /// The token the next request carries, or `SignedOut` with none.
    fn signed_in(&self) -> Result<String, BrainFailure> {
        match (self.token)() {
            Some(token) if !token.trim().is_empty() => Ok(token),
            _ => Err(Unavailable::SignedOut.failure()),
        }
    }

    /// Whether a refused `token` was renewed into another one, to ask once more with.
    fn renewed(&self, token: &str) -> bool {
        let Some(renew) = self.renew.as_ref() else {
            return false;
        };
        renew(token).is_some_and(|fresh| !fresh.trim().is_empty() && fresh != token)
    }

    fn current(&self) -> Result<Arc<OpenAiCompatible>, BrainFailure> {
        let model = self.model.read().unwrap_or_else(|p| p.into_inner()).clone();
        let mut made = self.made.lock().unwrap_or_else(|p| p.into_inner());
        if let Some((name, client)) = made.as_ref()
            && *name == model
        {
            return Ok(Arc::clone(client));
        }
        let token = Arc::clone(&self.token);
        let mut options = OpenAiOptions::new(&self.url, &model)
            .with_images(reads_pictures(&model))
            .with_cache(anthropics(&model))
            .with_key(move || token())
            .with_refusals(Arc::new(refusal));
        if let Some(effort) = self.effort.as_ref().filter(|_| anthropics(&model)) {
            options = options.with_effort(effort);
        }
        let client = Arc::new(OpenAiCompatible::new(options).map_err(BrainFailure::Protocol)?);
        *made = Some((model, Arc::clone(&client)));
        Ok(client)
    }
}

impl Model for EndueModel {
    fn chat(
        &self,
        tools: &[Value],
        required: bool,
        messages: &[Value],
        on: &mut dyn FnMut(Piece<'_>),
    ) -> Result<Answer, BrainFailure> {
        let token = self.signed_in()?;
        let client = self.current()?;
        match client.chat(tools, required, messages, on) {
            Err(failure) if failure == Unavailable::SignedOut.failure() && self.renewed(&token) => {
                client.chat(tools, required, messages, on)
            }
            answered => answered,
        }
    }

    fn ready(&self) {
        drop(self.reachable());
    }

    fn reachable(&self) -> Result<(), BrainFailure> {
        self.signed_in()?;
        self.current()?.reachable()
    }

    fn address(&self) -> String {
        self.url.clone()
    }

    fn name(&self) -> String {
        self.model.read().unwrap_or_else(|p| p.into_inner()).clone()
    }

    fn images(&self) -> bool {
        reads_pictures(&self.name())
    }

    /// Nobody signed in, nobody asked: the turn goes on to the next brain without a word to endue AI.
    fn window(&self) -> Option<u64> {
        self.signed_in().ok()?;
        self.current().ok()?.window()
    }
}

/// How the ids of the models known to read pictures begin. endue AI's list does not say which do,
/// and one that does not refuses the whole request, so any other model gets none (ADR 0972).
const SEEING: &[&str] = &[
    "anthropic/claude-",
    "google/gemini-",
    "openai/gpt-4.1",
    "openai/gpt-4o",
    "openai/gpt-5",
    "openai/gpt-6",
];

/// Whether endue AI's `model` reads the pictures of a look (ADR 0466).
fn reads_pictures(model: &str) -> bool {
    let model = model.trim().to_ascii_lowercase();
    SEEING.iter().any(|start| model.starts_with(start))
}

/// Whether endue AI's `model` is Anthropic's: those keep what they read only when a request asks, and
/// the others that keep it do so unasked (ADR 0972); and they think hard unless told how hard, while
/// some of the others would only begin to think if told.
fn anthropics(model: &str) -> bool {
    model
        .trim()
        .to_ascii_lowercase()
        .starts_with("anthropic/claude-")
}

/// What endue AI's refusals mean (its model API's errors): 401 nobody signed in, 402 no credits,
/// 403 `plan_required` a plan without its models, 403 `model_not_allowed` and 404
/// `model_not_found` a model not to be had. Anything else reads as usual.
fn refusal(status: u16, body: &str) -> Option<BrainFailure> {
    let code = serde_json::from_str::<Value>(body)
        .ok()
        .and_then(|v| v["error"]["code"].as_str().map(str::to_owned))
        .unwrap_or_default();
    let reason = match (status, code.as_str()) {
        (401, _) => Unavailable::SignedOut,
        (402, _) => Unavailable::Credits,
        (403, "plan_required") => Unavailable::Plan,
        (403, "model_not_allowed") | (404, "model_not_found") => Unavailable::Model,
        _ => return None,
    };
    Some(reason.failure())
}

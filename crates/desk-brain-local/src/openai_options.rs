//! What an OpenAI-compatible connection is made of (`OpenAiOptions`): where it is, which model it
//! asks, what that model can do and is asked to do, and where the key comes from.

use std::fmt;
use std::sync::Arc;

use desk_brain::BrainFailure;

/// Where the key comes from, asked for each request (the OS keychain, in the desk).
pub type KeySource = Arc<dyn Fn() -> Option<String> + Send + Sync>;
/// What a server's own refusals mean (endue AI's, ADR 0884): its status and body give a failure of
/// its own, or none for the usual reading (`openai_wire::refusal`).
pub type Refusals = Arc<dyn Fn(u16, &str) -> Option<BrainFailure> + Send + Sync>;

/// What an OpenAI-compatible connection is: its address (with `/v1`), its model, the window the
/// person set, whether the model reads pictures, whether its provider is asked to keep what it read
/// (`prompt_cache`), how hard the model thinks, and where its key comes from.
#[derive(Clone)]
pub struct OpenAiOptions {
    pub url: String,
    pub model: String,
    pub window: Option<u64>,
    pub images: bool,
    pub cache: bool,
    pub effort: Option<String>,
    pub(crate) key: Option<KeySource>,
    pub(crate) refusals: Option<Refusals>,
}

impl OpenAiOptions {
    pub fn new(url: &str, model: &str) -> Self {
        Self {
            url: url.trim().to_owned(),
            model: model.trim().to_owned(),
            window: None,
            images: false,
            cache: false,
            effort: None,
            key: None,
            refusals: None,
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

    /// Whether each request asks the provider to keep what it read for the next one (ADR 0972); only
    /// for a server that takes Anthropic's `cache_control`, since others may refuse it.
    pub fn with_cache(mut self, cache: bool) -> Self {
        self.cache = cache;
        self
    }

    /// How hard the model thinks before each answer, as OpenRouter's `reasoning.effort` says it
    /// (`low` to `max`); without one the model keeps its own. Only for a server that takes it and a
    /// model that thinks, since others may refuse it.
    pub fn with_effort(mut self, effort: impl Into<String>) -> Self {
        self.effort = Some(effort.into());
        self
    }

    /// The key's source, asked for each request; `None` or an empty key sends none.
    pub fn with_key(mut self, key: impl Fn() -> Option<String> + Send + Sync + 'static) -> Self {
        self.key = Some(Arc::new(key));
        self
    }

    /// The server's own reading of a refused chat, before the usual one.
    pub fn with_refusals(mut self, refusals: Refusals) -> Self {
        self.refusals = Some(refusals);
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
            .field("cache", &self.cache)
            .field("effort", &self.effort)
            .field("key", &self.key.as_ref().map(|_| "(kept apart)"))
            .field("refusals", &self.refusals.is_some())
            .finish()
    }
}

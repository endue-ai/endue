//! The brains a desk chooses from (ADR 0094): endue AI, the local brain on Ollama,
//! examples/brain-echo, the person's own Claude Code (ADR 0109) and Codex, and the connections the
//! person added (ADR 0712). The runtime's settings (brain_roles.rs) pick the talk brain of every
//! turn (`brain.use`, init.yaml: `desk.brain.use`), the work brain, the order to try and whether
//! only brains on this computer answer; `brain.model` names the local model and
//! `brain.claude-model` Claude Code's (ADR 0296; empty: Claude Code's own). A brain that cannot
//! answer hands its turn to the work brain, the person's order, then the next of endue, Codex,
//! Claude Code and the local brain that can (FALLBACK_ORDER), and has it back when none can
//! (ADR 0902); a brain on this computer never reaches out. Each brain keeps its sessions in a file
//! of its own, and they share turn numbers so turn ids never repeat.

use std::collections::BTreeMap;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, AtomicU64};
use std::sync::{Arc, Mutex, MutexGuard, OnceLock, Weak};

use desk_brain::Brain;
use desk_bridge::{BrainConnection, BrainConnectionsCheckResult, BrainFoundServer, BrainName};
use desk_sys::keychain::Keychain;

use crate::brain_roles::{BrainRef, Connection, Roles};
use crate::conversation::{BrainMode, BrainOptions, Conversation, Fallback, Tools};
use crate::events::EventBus;

/// The order a turn goes down when its brain cannot answer: the person's endue AI, then their own
/// Codex, their own Claude Code, then a model on this computer.
pub const FALLBACK_ORDER: [BrainName; 4] = [
    BrainName::Endue,
    BrainName::Codex,
    BrainName::Claude,
    BrainName::Local,
];

/// The local model when the runtime's `brain.model` names none: any chat model the server holds
/// (desk-brain-local's `ANY_MODEL`), never one it does not.
pub const DEFAULT_LOCAL_MODEL: &str = "any";

/// Makes the local brain for a model (the app: `LocalBrain` on Ollama).
pub type LocalBrains = Arc<dyn Fn(&str) -> Result<Arc<dyn Brain>, String> + Send + Sync>;

/// What makes brains of the connections the person adds (ADR 0712; the app: desk-brain-local's
/// `OpenAiCompatible`). `key` names the connection's key in the keychain (`brain/<key>`), read
/// by the brain for each request; the core never hands a key over.
pub trait BrainConnections: Send + Sync {
    /// The brain of `connection`.
    fn make(
        &self,
        connection: &BrainConnection,
        key: Option<&str>,
    ) -> Result<Arc<dyn Brain>, String>;
    /// Whether it answers, which models it lists and whether its model calls a tool when asked.
    fn check(&self, connection: &BrainConnection, key: Option<&str>)
    -> BrainConnectionsCheckResult;
    /// The servers on this computer at their usual ports.
    fn found(&self) -> Vec<BrainFoundServer>;
}

/// The brains a desk can choose from. Any may be missing; a choice the desk does not have goes to
/// the first it has, in the order endue, echo, local.
#[derive(Clone, Default)]
pub struct Brains {
    endue: Option<Arc<dyn Brain>>,
    /// endue AI answers in words only: its Eris runs none of the desk's tools (ADR 0794).
    endue_words: bool,
    /// Sets the model endue AI is asked with (brain_endue_model.rs, ADR 0884).
    pub(crate) endue_model: Option<crate::brain_endue_model::EndueModels>,
    echo: Option<Arc<dyn Brain>>,
    claude: Option<Arc<dyn Brain>>,
    codex: Option<Arc<dyn Brain>>,
    claude_models: Option<LocalBrains>,
    local: Option<LocalBrains>,
    pub(crate) connections: Option<Arc<dyn BrainConnections>>,
    pub(crate) keychain: Option<Arc<dyn Keychain>>,
    pub(crate) folder: Option<PathBuf>,
    options: BrainOptions,
}

impl Brains {
    /// endue AI: the brain behind the person's endue ID.
    pub fn with_endue(mut self, brain: Arc<dyn Brain>) -> Self {
        self.endue = Some(brain);
        self
    }

    /// endue AI as a brain that answers in words only (the person's Eris on endue AI, FT-01): a
    /// turn that offers the desk's tools goes straight to the brain after it (ADR 0794).
    pub fn with_endue_words(mut self, brain: Arc<dyn Brain>) -> Self {
        self.endue = Some(brain);
        self.endue_words = true;
        self
    }

    /// examples/brain-echo, or any brain a developer points the desk at.
    pub fn with_echo(mut self, brain: Arc<dyn Brain>) -> Self {
        self.echo = Some(brain);
        self
    }

    /// The person's own Claude Code, asked as a model without tools of its own (ADR 0109). Like
    /// endue, a turn it cannot answer goes to the local brain.
    pub fn with_claude(mut self, brain: Arc<dyn Brain>) -> Self {
        self.claude = Some(brain);
        self
    }

    /// The person's own Codex CLI, asked as Claude Code is. Like endue, a turn it cannot answer
    /// goes down FALLBACK_ORDER.
    pub fn with_codex(mut self, brain: Arc<dyn Brain>) -> Self {
        self.codex = Some(brain);
        self
    }

    /// Claude Code with a model of the person's choice (`brain.claude-model`), made once per model;
    /// without a model the one `with_claude` gave answers.
    pub fn with_claude_models(
        mut self,
        make: impl Fn(&str) -> Result<Arc<dyn Brain>, String> + Send + Sync + 'static,
    ) -> Self {
        self.claude_models = Some(Arc::new(make));
        self
    }

    /// The local brain, made once per model as the setting names it.
    pub fn with_local(
        mut self,
        make: impl Fn(&str) -> Result<Arc<dyn Brain>, String> + Send + Sync + 'static,
    ) -> Self {
        self.local = Some(Arc::new(make));
        self
    }

    /// Make brains of the connections the person adds (ADR 0712).
    pub fn with_connections(mut self, connections: Arc<dyn BrainConnections>) -> Self {
        self.connections = Some(connections);
        self
    }

    /// Keep the connections' keys in `keychain`, as `brain/<id>`. Without one, a key given to
    /// brain.connections.set is refused.
    pub fn with_keychain(mut self, keychain: Option<Arc<dyn Keychain>>) -> Self {
        self.keychain = keychain;
        self
    }

    /// Keep each brain's sessions in `folder`: `brain.json` (endue), `brain-echo.json`,
    /// `brain-claude.json` and `brain-local-<model>.json`. Without it they last until the core goes.
    pub fn with_folder(mut self, folder: impl Into<PathBuf>) -> Self {
        self.folder = Some(folder.into());
        self
    }

    /// Leases and retries for every brain; their state files and modes are set per brain.
    pub fn with_options(mut self, options: BrainOptions) -> Self {
        self.options = options;
        self
    }

    fn has(&self, name: BrainName) -> bool {
        match name {
            BrainName::Endue => self.endue.is_some(),
            BrainName::Echo => self.echo.is_some(),
            BrainName::Claude => self.claude.is_some(),
            BrainName::Codex => self.codex.is_some(),
            BrainName::Local => self.local.is_some(),
            BrainName::Custom => self.connections.is_some(),
        }
    }
}

/// The conversation a turn goes to now, and where it goes when that brain is out of reach.
pub(crate) struct Picked {
    pub conversation: Arc<Conversation>,
    pub fallback: Option<Fallback>,
    /// The brain the desk chose; `None` on a desk with one brain (`with_brain`).
    pub chosen: Option<BrainName>,
}

pub(crate) struct BrainChoice {
    brains: Brains,
    events: EventBus,
    made: Mutex<BTreeMap<String, Arc<Conversation>>>,
    said: Arc<AtomicBool>,
    turns: Arc<AtomicU64>,
    asks: Arc<AtomicU64>,
    tools: OnceLock<Weak<dyn Tools>>,
    /// What the settings named that Eris cannot use, each said once (brain_roles.rs).
    pub(crate) told: Mutex<std::collections::BTreeSet<String>>,
    /// The way back for the brain settings (brain_history.rs).
    pub(crate) history: Mutex<crate::brain_history::BrainHistory>,
}

impl BrainChoice {
    pub(crate) fn new(brains: Brains, events: EventBus) -> Self {
        Self {
            brains,
            events,
            made: Mutex::default(),
            said: Arc::default(),
            turns: Arc::default(),
            asks: Arc::default(),
            tools: OnceLock::new(),
            told: Mutex::default(),
            history: Mutex::default(),
        }
    }

    pub(crate) fn brains(&self) -> &Brains {
        &self.brains
    }

    /// The talk brain's conversation now, and the chain after it (`roles`, brain_roles.rs).
    pub(crate) fn pick(&self, roles: &Roles, model: &str, claude_model: &str) -> Option<Picked> {
        let (first, conversation) = roles.first().into_iter().find_map(|brain| {
            let made = match &brain {
                BrainRef::Named(BrainName::Claude)
                    if !claude_model.is_empty() && self.brains.claude_models.is_some() =>
                {
                    self.claude_with(claude_model)
                }
                _ => self.made(&brain, roles, model),
            };
            made.map(|made| (brain, made))
        })?;
        let chain: Vec<_> = roles
            .chain(&first)
            .into_iter()
            .filter_map(|next| Some((next.name(), self.made(&next, roles, model)?)))
            .collect();
        let fallback = (!chain.is_empty()).then(|| Fallback {
            chain,
            said: Arc::clone(&self.said),
            standing_in: false,
        });
        Some(Picked {
            conversation,
            fallback,
            chosen: Some(first.name()),
        })
    }

    /// The conversation with `brain`: one of the desk's own, or a connection `roles` holds.
    fn made(&self, brain: &BrainRef, roles: &Roles, model: &str) -> Option<Arc<Conversation>> {
        match brain {
            BrainRef::Named(BrainName::Custom) => None,
            BrainRef::Named(name) => self
                .brains
                .has(*name)
                .then(|| self.conversation(*name, model))?,
            BrainRef::Connection(id) => self.connection(roles.connections.get(id)?),
        }
    }

    /// The conversation with `connection`, made again when what it says changes. Its sessions
    /// stay in one file by id; it is on this computer when its address is.
    fn connection(&self, connection: &Connection) -> Option<Arc<Conversation>> {
        let made = self.brains.connections.as_ref()?;
        let id = connection.info.id.clone();
        let key = format!("connection:{id}:{}", connection.to_value());
        if let Some(made) = self.lock().get(&key) {
            return Some(Arc::clone(made));
        }
        let brain = made
            .make(&connection.info, connection.key.as_deref())
            .ok()?;
        let mode = if connection.on_this_computer() {
            BrainMode::Local {
                model: connection.info.model.clone(),
            }
        } else {
            BrainMode::Cloud
        };
        let file = format!("brain-connection-{id}.json");
        Some(self.keep(key, file, (mode, Some(id)), brain))
    }

    /// The conversation with `name`, made the first time it is asked for.
    fn conversation(&self, name: BrainName, model: &str) -> Option<Arc<Conversation>> {
        let (key, file, mode) = match name {
            BrainName::Endue => (
                "endue".to_owned(),
                "brain.json".to_owned(),
                BrainMode::Cloud,
            ),
            BrainName::Echo => (
                "echo".to_owned(),
                "brain-echo.json".to_owned(),
                BrainMode::Cloud,
            ),
            BrainName::Claude => (
                "claude".to_owned(),
                "brain-claude.json".to_owned(),
                BrainMode::Cloud,
            ),
            BrainName::Codex => (
                "codex".to_owned(),
                "brain-codex.json".to_owned(),
                BrainMode::Cloud,
            ),
            BrainName::Local => (
                format!("local:{model}"),
                format!("brain-local-{}.json", file_safe(model)),
                BrainMode::Local {
                    model: model.to_owned(),
                },
            ),
            // A connection is made by its id (`connection`), never by name alone.
            BrainName::Custom => return None,
        };
        if let Some(made) = self.lock().get(&key) {
            return Some(Arc::clone(made));
        }
        let brain = match name {
            BrainName::Endue => self.brains.endue.clone()?,
            BrainName::Echo => self.brains.echo.clone()?,
            BrainName::Claude => self.brains.claude.clone()?,
            BrainName::Codex => self.brains.codex.clone()?,
            BrainName::Local => (self.brains.local.as_ref()?)(model).ok()?,
            BrainName::Custom => return None,
        };
        Some(self.keep(key, file, (mode, None), brain))
    }

    /// The conversation with Claude Code on `model`, made the first time it is asked for.
    fn claude_with(&self, model: &str) -> Option<Arc<Conversation>> {
        let key = format!("claude:{model}");
        if let Some(made) = self.lock().get(&key) {
            return Some(Arc::clone(made));
        }
        let brain = (self.brains.claude_models.as_ref()?)(model).ok()?;
        let file = format!("brain-claude-{}.json", file_safe(model));
        Some(self.keep(key, file, (BrainMode::Cloud, None), brain))
    }

    /// A conversation with `brain`, its sessions in `file`, kept under `key` (the first one made
    /// wins); `mode` is what brain.status names, with the connection it talks to.
    fn keep(
        &self,
        key: String,
        file: String,
        (mode, connection): (BrainMode, Option<String>),
        brain: Arc<dyn Brain>,
    ) -> Arc<Conversation> {
        let options = BrainOptions {
            state_file: self.brains.folder.as_ref().map(|folder| folder.join(file)),
            mode,
            words_only: key == "endue" && self.brains.endue_words,
            connection,
            ..self.brains.options.clone()
        };
        let events = self.events.clone();
        let (turns, asks) = (Arc::clone(&self.turns), Arc::clone(&self.asks));
        let made = Conversation::counted(brain, events, options, turns, asks);
        if let Some(tools) = self.tools.get() {
            made.route(tools.clone());
        }
        let mut all = self.lock();
        Arc::clone(all.entry(key).or_insert(made))
    }

    pub(crate) fn route(&self, tools: Weak<dyn Tools>) {
        if self.tools.set(tools.clone()).is_ok() {
            for made in self.lock().values() {
                made.route(tools.clone());
            }
        }
    }

    fn lock(&self) -> MutexGuard<'_, BTreeMap<String, Arc<Conversation>>> {
        self.made
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
    }
}

/// A model name as part of a file name: letters, digits, `.`, `-` and `_`; anything else is `_`.
fn file_safe(model: &str) -> String {
    model
        .chars()
        .map(|c| match c {
            'a'..='z' | 'A'..='Z' | '0'..='9' | '.' | '-' | '_' => c,
            _ => '_',
        })
        .collect()
}

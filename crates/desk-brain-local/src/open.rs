//! How a brain on this machine is opened: on Ollama, on the person's own Claude Code or Codex, or on
//! any other model, endue AI's among them.

use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use desk_brain::Closes;
use desk_brain_endue::http::Endpoint;

use crate::ollama::Ollama;
use crate::store::State;
use crate::window::Learned;
use crate::{ClaudeCodeOptions, CodexOptions, LocalBrain, LocalBrainOptions, Model};
use crate::{claude, codex, time};

impl LocalBrain {
    /// The brain whose state lives in `folder` (created when missing), in `STATE_FILE`.
    pub fn open(folder: impl AsRef<Path>, options: LocalBrainOptions) -> Result<Self, String> {
        if options.model.trim().is_empty() {
            return Err("LocalBrainOptions names no model".to_owned());
        }
        let endpoint = Endpoint::parse(&options.base_url)?;
        options.check_agent()?;
        let model = options.model.clone();
        let ollama = Ollama::new(endpoint, model, options.window);
        Self::with_backend(folder.as_ref().to_path_buf(), Box::new(ollama), options)
    }

    /// The brain whose answers come from the person's Claude Code (`claude -p`, without its own
    /// tools, ADR 0109) and whose state lives in `folder`, which is also the program's folder.
    pub fn claude_code(
        folder: impl AsRef<Path>,
        claude: ClaudeCodeOptions,
    ) -> Result<Self, String> {
        let folder = folder.as_ref().to_path_buf();
        let options = LocalBrainOptions::new(claude.model.as_deref().unwrap_or("claude"));
        let backend = claude::ClaudeCode::new(claude, folder.clone());
        Self::with_backend(folder, Box::new(backend), options)
    }

    /// The brain whose answers come from the person's Codex CLI (`codex exec` in a read-only
    /// sandbox, the recipe of ADR 0109) and whose state lives in `folder`, also the program's.
    pub fn codex(folder: impl AsRef<Path>, codex: CodexOptions) -> Result<Self, String> {
        let folder = folder.as_ref().to_path_buf();
        let options = LocalBrainOptions::new(codex.model.as_deref().unwrap_or("codex"));
        let backend = codex::Codex::new(codex, folder.clone());
        Self::with_backend(folder, Box::new(backend), options)
    }

    /// The brain whose answers come from `model`, named `name`, its state in `folder`: endue AI's
    /// (`EndueModel`), an OpenAI-compatible server's, or a model another crate brings.
    pub fn with_model(
        folder: impl AsRef<Path>,
        name: &str,
        model: Box<dyn Model>,
    ) -> Result<Self, String> {
        let folder = folder.as_ref().to_path_buf();
        Self::with_backend(folder, model, LocalBrainOptions::new(name))
    }

    fn with_backend(
        folder: PathBuf,
        backend: Box<dyn Model>,
        options: LocalBrainOptions,
    ) -> Result<Self, String> {
        fs::create_dir_all(&folder)
            .map_err(|e| format!("{} cannot be created: {e}", folder.display()))?;
        let state = State::load(&folder)?;
        Ok(Self {
            backend,
            model: options.model,
            tools: options.tools,
            agent: options.agent,
            folder,
            state: Mutex::new(state),
            clock: Box::new(time::now_ms),
            learned: Learned::default(),
            closes: Closes::WithCheck,
            settling: Mutex::default(),
        })
    }
}

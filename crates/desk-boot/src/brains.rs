//! The brains the desk chooses from for Eris (ADR 0094, amended for FT-01): the person's own Eris
//! on endue AI with their endue ID, their own Codex and Claude Code (ADR 0109), the local brain on
//! Ollama, examples/brain-echo and the connections the person adds (ADR 0712), their keys in
//! `keychain`. The runtime's setting `brain.use` picks one per turn (desk-core's
//! brain_choice.rs); a turn it cannot answer goes down endue, Codex, Claude Code, local. Each
//! address can be moved with an environment variable.

use std::path::{Path, PathBuf};
use std::sync::Arc;

use desk_brain::Brain;
use desk_brain_endue::HttpBrain;
use desk_brain_local::{
    ClaudeCodeOptions, CodexOptions, DEFAULT_BASE_URL, LocalBrain, LocalBrainOptions, find_claude,
    find_codex,
};
use desk_core::account::{Account, Keychain};
use desk_core::{Brains, studio_tokens};
use desk_platform::Platform;

use crate::brain_connections::OpenAiConnections;
use crate::endue_eris::EndueEris;
use crate::report::Channel;

/// examples/brain-echo (`just brain-echo`) unless `DESK_ECHO_URL` says otherwise.
pub const DEFAULT_ECHO_URL: &str = desk_env::DESK_ECHO_URL.default();

/// Every brain this desk can reach, keeping their sessions in `data`. endue is the person's Eris on
/// endue AI, asked with `account`'s token (`DESK_BRAIN_URL` points it at a `specs/brain/v0` brain
/// instead); Codex and Claude Code are `DESK_CODEX_PATH` and `DESK_CLAUDE_PATH`, else the program
/// found on PATH or where its installers put it, with `DESK_CODEX_MODEL`, `DESK_CODEX_EFFORT` and
/// `DESK_CLAUDE_MODEL`; Ollama is at `DESK_OLLAMA_URL` (its own default otherwise).
pub fn brains(
    data: &Path,
    home: &Path,
    account: Arc<Account>,
    keychain: Option<Arc<dyn Keychain>>,
) -> Brains {
    let connections = OpenAiConnections::new(data.join("connection-brains"), keychain.clone());
    let mut brains = Brains::default()
        .with_folder(data)
        .with_connections(Arc::new(connections))
        .with_keychain(keychain);
    match endue(data, account) {
        // Her Eris on endue AI answers in words only: turns with the desk's tools go on (ADR 0794).
        Ok((brain, Words::Only)) => brains = brains.with_endue_words(brain),
        Ok((brain, Words::AndTools)) => brains = brains.with_endue(brain),
        Err(why) => no_brain("endue AI", &why),
    }
    match HttpBrain::new(&url(desk_env::DESK_ECHO_URL, DEFAULT_ECHO_URL)) {
        Ok(brain) => brains = brains.with_echo(Arc::new(brain)),
        Err(why) => no_brain("echo", &why),
    }
    let path = desk_env::PATH.os();
    // A Codex or Claude Code not found now still answers as the name on PATH, or is unreachable,
    // so the choice exists and the next brain stands in.
    let codex = desk_env::DESK_CODEX_PATH
        .get()
        .or_else(|| find_codex(path.clone(), Some(home.to_path_buf())))
        .unwrap_or_else(|| PathBuf::from("codex"));
    let mut options = CodexOptions::new(codex);
    if let Some(model) = desk_env::DESK_CODEX_MODEL.get() {
        options = options.with_model(model);
    }
    if let Some(effort) = desk_env::DESK_CODEX_EFFORT.get() {
        options = options.with_effort(effort);
    }
    match LocalBrain::codex(data.join("codex-brain"), options) {
        Ok(brain) => brains = brains.with_codex(Arc::new(brain)),
        Err(why) => no_brain("Codex", &why),
    }
    let program = desk_env::DESK_CLAUDE_PATH
        .get()
        .or_else(|| find_claude(path, Some(home.to_path_buf())))
        .unwrap_or_else(|| PathBuf::from("claude"));
    let mut claude = ClaudeCodeOptions::new(program.clone());
    if let Some(model) = desk_env::DESK_CLAUDE_MODEL.get() {
        claude = claude.with_model(model);
    }
    match LocalBrain::claude_code(data.join("claude-brain"), claude) {
        Ok(brain) => brains = brains.with_claude(Arc::new(brain)),
        Err(why) => no_brain("Claude Code", &why),
    }
    // The model the person chose for Eris (`brain.claude-model`, ADR 0296), each in a folder of its own.
    let claude_models = data.join("claude-brain-models");
    brains = brains.with_claude_models(move |model: &str| {
        let options = ClaudeCodeOptions::new(program.clone()).with_model(model.to_owned());
        let brain = LocalBrain::claude_code(claude_models.join(file_safe(model)), options)?;
        Ok(Arc::new(brain) as Arc<dyn Brain>)
    });
    let ollama = url(desk_env::DESK_OLLAMA_URL, DEFAULT_BASE_URL);
    let folder = data.join("local-brain");
    brains.with_local(move |model: &str| {
        let options = LocalBrainOptions::new(model).with_base_url(ollama.clone());
        let brain = LocalBrain::open(folder.join(file_safe(model)), options)?;
        Ok(Arc::new(brain) as Arc<dyn Brain>)
    })
}

/// Whether the `endue` brain runs the desk's tools or answers in words only.
enum Words {
    Only,
    AndTools,
}

/// The `endue` brain: a `specs/brain/v0` brain at `DESK_BRAIN_URL` when it is set, else the
/// person's Eris on endue AI (`DESK_ENDUE_PLATFORM_URL` moves endue AI, as for the agent bar),
/// which answers in words only. A release build hands the person's endue ID token only to
/// endue's own service: a brain at an address set by a variable gets none.
fn endue(data: &Path, account: Arc<Account>) -> Result<(Arc<dyn Brain>, Words), String> {
    if let Some(at) = desk_env::DESK_BRAIN_URL
        .get()
        .filter(|at| !at.trim().is_empty())
    {
        let brain = HttpBrain::new(&at).map_err(|e| e.to_string())?;
        let brain = if cfg!(debug_assertions) {
            brain.with_token_source(Arc::new(move || account.token()))
        } else {
            brain
        };
        return Ok((Arc::new(brain), Words::AndTools));
    }
    let platform = Platform::from_env(studio_tokens(&account)).map_err(|e| e.message)?;
    let eris = EndueEris::new(Box::new(platform));
    let brain = LocalBrain::with_model(data.join("endue-brain"), "endue", Box::new(eris))?;
    Ok((Arc::new(brain), Words::Only))
}

fn no_brain(name: &str, why: &impl std::fmt::Display) {
    let said = Channel::Boot.warn(format!("no {name} brain ({why})"));
    said.about("brain", name).say();
}

fn url(variable: desk_env::Text, default: &str) -> String {
    variable.get().unwrap_or_else(|| default.to_owned())
}

/// A model name as a folder name: letters, digits, `.`, `-` and `_`; anything else is `_`.
fn file_safe(model: &str) -> String {
    model
        .chars()
        .map(|c| match c {
            'a'..='z' | 'A'..='Z' | '0'..='9' | '.' | '-' | '_' => c,
            _ => '_',
        })
        .collect()
}

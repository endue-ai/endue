//! The real brains a run can ask, by the name `just eval-eris` writes into its request:
//! `endue` (a `specs/brain/v0` brain, at the address and with the token `endue run` takes),
//! `codex` and `claude` (the agent programs the desk would start, with the models it would name),
//! `local` or `local:<model>` (Ollama, where the desk finds it) and `echo` (examples/brain-echo).
//! The run sets no variable of its own: each brain reads the desk's (docs/environment.md). Each
//! errand's brain keeps its state in the errand's own folder.

use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Arc;

use desk_brain::Brain;
use desk_brain_endue::HttpBrain;
use desk_brain_local::{
    ANY_MODEL, ClaudeCodeOptions, CodexOptions, DEFAULT_BASE_URL, LocalBrain, LocalBrainOptions,
    find_claude, find_codex,
};
use serde::Deserialize;

/// Where `just eval-eris` writes what it asks of the run, under the repository (it removes the
/// file once the run ends).
pub const REQUEST: &str = "target/eval-eris/request.json";

/// What `just eval-eris` asks of the run: the brain, as the person named it, and the report's file.
#[derive(Deserialize)]
pub struct Request {
    pub brain: String,
    pub report: PathBuf,
}

/// The request `just eval-eris` wrote; a run started any other way is refused.
pub fn request(root: &Path) -> Request {
    let file = root.join(REQUEST);
    let text = fs::read_to_string(&file)
        .unwrap_or_else(|_| panic!("no {REQUEST}: run the set with just eval-eris <brain>"));
    serde_json::from_str(&text).unwrap_or_else(|why| panic!("{REQUEST} does not read: {why}"))
}

/// A brain the run asks, and the model it names in the report.
pub struct Named {
    pub name: String,
    pub model: Option<String>,
}

fn filled(value: Option<String>) -> Option<String> {
    value.filter(|v| !v.trim().is_empty())
}

/// Which brain a request names; a name the run does not know is refused.
pub fn named(value: &str) -> Result<Named, String> {
    let (name, model) = match value.split_once(':') {
        Some(("local", model)) if !model.is_empty() => ("local", Some(model.to_owned())),
        Some(_) => return Err(format!("no brain {value}")),
        None => (value, None),
    };
    let model = match name {
        "endue" | "echo" => None,
        "codex" => filled(desk_env::DESK_CODEX_MODEL.get()),
        "claude" => filled(desk_env::DESK_CLAUDE_MODEL.get()),
        "local" => model.or_else(|| Some(ANY_MODEL.to_owned())),
        _ => {
            return Err(format!(
                "no brain {value}: endue, codex, claude, local[:model] or echo"
            ));
        }
    };
    Ok(Named {
        name: name.to_owned(),
        model,
    })
}

/// The brain for one errand, its state in `folder`; `echo` is brain-echo at `echo`.
pub fn make(named: &Named, folder: &Path, echo: &str) -> Arc<dyn Brain> {
    let made: Result<Arc<dyn Brain>, String> = match named.name.as_str() {
        "echo" => HttpBrain::new(echo).map(|b| Arc::new(b) as Arc<dyn Brain>),
        "endue" => endue().map(|b| Arc::new(b) as Arc<dyn Brain>),
        "codex" => {
            let program = program(desk_env::DESK_CODEX_PATH.get(), "codex", find_codex);
            let mut options = CodexOptions::new(program);
            if let Some(model) = &named.model {
                options = options.with_model(model.clone());
            }
            LocalBrain::codex(folder, options).map(|b| Arc::new(b) as Arc<dyn Brain>)
        }
        "claude" => {
            let program = program(desk_env::DESK_CLAUDE_PATH.get(), "claude", find_claude);
            let mut options = ClaudeCodeOptions::new(program);
            if let Some(model) = &named.model {
                options = options.with_model(model.clone());
            }
            LocalBrain::claude_code(folder, options).map(|b| Arc::new(b) as Arc<dyn Brain>)
        }
        _ => {
            let model = named.model.clone().unwrap_or_else(|| ANY_MODEL.to_owned());
            let url = filled(desk_env::DESK_OLLAMA_URL.get())
                .unwrap_or_else(|| DEFAULT_BASE_URL.to_owned());
            let options = LocalBrainOptions::new(model).with_base_url(url);
            LocalBrain::open(folder, options).map(|b| Arc::new(b) as Arc<dyn Brain>)
        }
    };
    made.unwrap_or_else(|why| panic!("no {} brain: {why}", named.name))
}

/// The brain `endue run` asks (crates/desk-cli/src/headless.rs), with its token: sent only over
/// HTTPS or to a brain on this computer.
fn endue() -> Result<HttpBrain, String> {
    let url = filled(desk_env::ENDUE_BRAIN_URL.get())
        .or_else(|| filled(desk_env::DESK_BRAIN_URL.get()))
        .ok_or("set ENDUE_BRAIN_URL to a specs/brain/v0 brain, as for endue run")?;
    let brain = HttpBrain::new(&url)?;
    let Some(token) = filled(desk_env::ENDUE_BRAIN_TOKEN.get()) else {
        return Ok(brain);
    };
    if !token.bytes().all(|b| b.is_ascii_graphic()) {
        return Err("ENDUE_BRAIN_TOKEN must be a valid bearer token".to_owned());
    }
    if !brain.is_secure_or_loopback() {
        return Err("use HTTPS for ENDUE_BRAIN_TOKEN or a brain on this computer".to_owned());
    }
    Ok(brain.with_token(token))
}

/// An agent program: the desk's path for it, else the one found on PATH, else its bare name. The
/// installers' folders under the home are not searched: the run does not read the home.
fn program(
    set: Option<PathBuf>,
    name: &str,
    find: fn(Option<std::ffi::OsString>, Option<PathBuf>) -> Option<PathBuf>,
) -> PathBuf {
    set.filter(|path| !path.as_os_str().is_empty())
        .or_else(|| find(std::env::var_os("PATH"), None))
        .unwrap_or_else(|| PathBuf::from(name))
}

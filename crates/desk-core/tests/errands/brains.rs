//! The real brains a run can ask, by the name `DESK_EVAL_BRAIN` gives (scripts/eval-eris.mjs):
//! `endue` (a `specs/brain/v0` brain at `DESK_BRAIN_URL`, with `DESK_EVAL_TOKEN` when it needs
//! one), `codex` and `claude` (the agent programs, `DESK_CODEX_PATH` and `DESK_CLAUDE_PATH` else
//! the name on PATH, with `DESK_CODEX_MODEL` and `DESK_CLAUDE_MODEL`), `local` or `local:<model>`
//! (Ollama at `DESK_OLLAMA_URL`) and `echo` (examples/brain-echo). Each errand's brain keeps its
//! state in the errand's own folder.

use std::env;
use std::path::{Path, PathBuf};
use std::sync::Arc;

use desk_brain::Brain;
use desk_brain_endue::HttpBrain;
use desk_brain_local::{
    ANY_MODEL, ClaudeCodeOptions, CodexOptions, DEFAULT_BASE_URL, LocalBrain, LocalBrainOptions,
    find_claude, find_codex,
};

/// A brain the run asks, and the model it names in the report.
pub struct Named {
    pub name: String,
    pub model: Option<String>,
}

fn var(name: &str) -> Option<String> {
    env::var(name).ok().filter(|v| !v.trim().is_empty())
}

/// Which brain `DESK_EVAL_BRAIN` names; a name the run does not know is refused.
pub fn named(value: &str) -> Result<Named, String> {
    let (name, model) = match value.split_once(':') {
        Some(("local", model)) if !model.is_empty() => ("local", Some(model.to_owned())),
        Some(_) => return Err(format!("no brain {value}")),
        None => (value, None),
    };
    let model = match name {
        "endue" | "echo" => None,
        "codex" => var("DESK_CODEX_MODEL"),
        "claude" => var("DESK_CLAUDE_MODEL"),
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
        "endue" => {
            let url = var("DESK_BRAIN_URL")
                .ok_or("endue: set DESK_BRAIN_URL to a specs/brain/v0 brain".to_owned());
            url.and_then(|url| HttpBrain::new(&url)).map(|brain| {
                let brain = match var("DESK_EVAL_TOKEN") {
                    Some(token) => brain.with_token(token),
                    None => brain,
                };
                Arc::new(brain) as Arc<dyn Brain>
            })
        }
        "codex" => {
            let program = program("DESK_CODEX_PATH", "codex", find_codex);
            let mut options = CodexOptions::new(program);
            if let Some(model) = &named.model {
                options = options.with_model(model.clone());
            }
            LocalBrain::codex(folder, options).map(|b| Arc::new(b) as Arc<dyn Brain>)
        }
        "claude" => {
            let program = program("DESK_CLAUDE_PATH", "claude", find_claude);
            let mut options = ClaudeCodeOptions::new(program);
            if let Some(model) = &named.model {
                options = options.with_model(model.clone());
            }
            LocalBrain::claude_code(folder, options).map(|b| Arc::new(b) as Arc<dyn Brain>)
        }
        _ => {
            let model = named.model.clone().unwrap_or_else(|| ANY_MODEL.to_owned());
            let url = var("DESK_OLLAMA_URL").unwrap_or_else(|| DEFAULT_BASE_URL.to_owned());
            let options = LocalBrainOptions::new(model).with_base_url(url);
            LocalBrain::open(folder, options).map(|b| Arc::new(b) as Arc<dyn Brain>)
        }
    };
    made.unwrap_or_else(|why| panic!("no {} brain: {why}", named.name))
}

/// An agent program: the variable's path, else the one found on PATH, else its bare name. The
/// installers' folders under the home are not searched: the run does not read the home.
fn program(
    variable: &str,
    name: &str,
    find: fn(Option<std::ffi::OsString>, Option<PathBuf>) -> Option<PathBuf>,
) -> PathBuf {
    var(variable)
        .map(PathBuf::from)
        .or_else(|| find(env::var_os("PATH"), None))
        .unwrap_or_else(|| PathBuf::from(name))
}

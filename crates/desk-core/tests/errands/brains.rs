//! The real brains a run can ask, by the name `just eval-eris` writes into its request:
//! `endue-ai` or `endue-ai:<model>` (endue AI's models in the desk's own loop, as a signed-in desk asks
//! them: through `just signed-in`), `endue` (a `specs/brain/v0` brain, at the address and with the
//! token `endue run` takes), `codex` and `claude` (the agent programs the desk would start, with the
//! models it would name),
//! `local` or `local:<model>` (Ollama, where the desk finds it) and `echo` (examples/brain-echo).
//! The run sets no variable of its own: each brain reads the desk's (docs/environment.md). Each
//! errand's brain keeps its state in the errand's own folder.

use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Arc;

use desk_brain::{Brain, Closes};
use desk_brain_endue::HttpBrain;
use desk_brain_local::{
    ANY_MODEL, ClaudeCodeOptions, CodexOptions, DEFAULT_BASE_URL, EndueModel, LocalBrain,
    LocalBrainOptions, find_claude, find_codex,
};
use desk_core::DEFAULT_ENDUE_MODEL;
use serde::Deserialize;

/// Where `just eval-eris` writes what it asks of the run, under the repository (it removes the
/// file once the run ends).
pub const REQUEST: &str = "target/eval-eris/request.json";

/// What `just eval-eris` asks of the run: the brain, as the person named it, the report's file, how
/// many errands may run side by side, and which, where not all.
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Request {
    pub brain: String,
    pub report: PathBuf,
    pub at_once: usize,
    only: Option<Vec<String>>,
}

impl Request {
    /// Those of `set` the run is of, each by its `id`: every one, or those that `only` names, where
    /// `computer-*` is each that begins so. A name of none stops the run, before anything is paid for.
    pub fn of<T>(&self, mut set: Vec<T>, id: impl Fn(&T) -> &str) -> Vec<T> {
        let Some(only) = &self.only else {
            return set;
        };
        let names = |name: &String, id: &str| match name.strip_suffix('*') {
            Some(start) => id.starts_with(start),
            None => id == name,
        };
        for name in only {
            let any = set.iter().any(|one| names(name, id(one)));
            assert!(any, "{name} names nothing of the set");
        }
        set.retain(|one| only.iter().any(|name| names(name, id(one))));
        set
    }
}

/// The request `just eval-eris` wrote; a run started any other way is refused.
pub fn request(root: &Path) -> Request {
    let file = root.join(REQUEST);
    let text = fs::read_to_string(&file)
        .unwrap_or_else(|_| panic!("no {REQUEST}: run the set with just eval-eris <brain>"));
    serde_json::from_str(&text).unwrap_or_else(|why| panic!("{REQUEST} does not read: {why}"))
}

/// A brain the run asks, the model it answers with, how hard that thinks when it is told to, and with
/// which calls it gives her closing words when it is told so (ADR 0991, ADR 0993).
pub struct Named {
    pub name: String,
    pub model: Option<String>,
    effort: Option<&'static str>,
    closes: Closes,
}

impl Named {
    /// The model as the report names it: one asked another way is another one to compare.
    pub fn reported(&self) -> Option<String> {
        let mut model = self.model.clone()?;
        if let Some(effort) = self.effort {
            model += &format!(", {effort} effort");
        }
        model += match self.closes {
            Closes::Never => ", no closing words",
            Closes::WithCheck => "",
            Closes::WithActs => ", closing words",
        };
        Some(model)
    }
}

fn filled(value: Option<String>) -> Option<String> {
    value.filter(|v| !v.trim().is_empty())
}

/// Which brain a request names; a name the run does not know is refused.
pub fn named(value: &str) -> Result<Named, String> {
    let (name, model) = match value.split_once(':') {
        Some((name @ ("local" | "endue-ai"), model)) if !model.is_empty() => {
            (name, Some(model.to_owned()))
        }
        Some(_) => return Err(format!("no brain {value}")),
        None => (value, None),
    };
    let model = match name {
        "endue" | "echo" => None,
        "endue-ai" => model.or_else(|| Some(DEFAULT_ENDUE_MODEL.to_owned())),
        "codex" => filled(desk_env::DESK_CODEX_MODEL.get()),
        "claude" => filled(desk_env::DESK_CLAUDE_MODEL.get()),
        "local" => model.or_else(|| Some(ANY_MODEL.to_owned())),
        _ => {
            return Err(format!(
                "no brain {value}: endue-ai[:model], endue, codex, claude, local[:model] or echo"
            ));
        }
    };
    let endue = name == "endue-ai";
    let effort = desk_env::DESK_ENDUE_EFFORT.get();
    let closing = desk_env::DESK_ENDUE_CLOSING.get();
    Ok(Named {
        name: name.to_owned(),
        model,
        effort: effort.filter(|_| endue),
        closes: Closes::named(closing.filter(|_| endue)),
    })
}

/// The brain for one errand, its state in `folder`; `echo` is brain-echo at `echo`.
pub fn make(named: &Named, folder: &Path, echo: &str) -> Arc<dyn Brain> {
    let made: Result<Arc<dyn Brain>, String> = match named.name.as_str() {
        "echo" => HttpBrain::new(echo).map(|b| Arc::new(b) as Arc<dyn Brain>),
        "endue" => endue().map(|b| Arc::new(b) as Arc<dyn Brain>),
        "endue-ai" => endue_ai(named, folder).map(|b| Arc::new(b) as Arc<dyn Brain>),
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

/// endue AI's models, asked as the desk asks them. An access token lives five minutes and a run takes
/// longer, so a run goes through `just signed-in`, which these variables lead to.
fn endue_ai(named: &Named, folder: &Path) -> Result<LocalBrain, String> {
    let token = filled(desk_env::DESK_ENDUE_TOKEN.get())
        .ok_or("nobody is signed in to endue: run just signed-in just eval-eris endue-ai")?;
    let base = filled(desk_env::DESK_ENDUE_PLATFORM_URL.get())
        .unwrap_or_else(|| desk_platform::DEFAULT_URL.to_owned());
    let model = named.model.as_deref().unwrap_or(DEFAULT_ENDUE_MODEL);
    let mut asked = EndueModel::new(&base, model, move || Some(token.clone()));
    if let Some(effort) = named.effort {
        asked = asked.with_effort(effort);
    }
    let brain = LocalBrain::with_model(folder, "endue", Box::new(asked))?;
    Ok(brain.with_closes(named.closes))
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

/// Those of `set` that a run is of, asked with `only` as `just eval-eris` writes it; null is none.
#[cfg(test)]
fn kept(only: &serde_json::Value, set: &[&'static str]) -> Vec<&'static str> {
    let mut asked = serde_json::json!({ "brain": "echo", "report": "r.json", "atOnce": 1 });
    if !only.is_null() {
        asked["only"] = only.clone();
    }
    let request: Request = serde_json::from_value(asked).expect("a request");
    request.of(set.to_vec(), |id| id)
}

#[test]
fn a_run_is_of_the_errands_its_request_names() {
    let set = ["computer-find", "computer-find-again", "git-branch", "note"];
    let of = |only: serde_json::Value| kept(&only, &set);
    assert_eq!(of(serde_json::Value::Null), set);
    // A whole name is that errand alone, and one with a star each that begins so, in the set's order.
    assert_eq!(of(serde_json::json!(["computer-find"])), ["computer-find"]);
    let two = ["computer-find", "computer-find-again", "note"];
    assert_eq!(of(serde_json::json!(["note", "computer-*"])), two);
    // Named twice, each is asked once.
    assert_eq!(of(serde_json::json!(["note", "no*", "note"])), ["note"]);
    assert_eq!(of(serde_json::json!(["*"])), set);
}

#[test]
#[should_panic(expected = "computer names nothing of the set")]
fn a_name_of_no_errand_stops_the_run() {
    kept(
        &serde_json::json!(["git-branch", "computer"]),
        &["git-branch", "computer-find"],
    );
}

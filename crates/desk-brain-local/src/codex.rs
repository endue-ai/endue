//! The person's own Codex CLI as a `LocalBrain`'s model, the same recipe ADR 0109 gives Claude
//! Code. Every answer is one run of `codex exec` in the brain's folder: a read-only sandbox, no git
//! repository asked for, no colour. The desk's tools go in the prompt, the answer comes back through
//! `--output-schema` into the file `--output-last-message` names, and the conversation goes on
//! stdin. It signs in with the person's own account, as their terminal does: Desk holds no key.

use std::ffi::OsString;
use std::fs;
use std::path::PathBuf;
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::Duration;

use desk_brain::{BrainErrorCode, BrainFailure, StopReason, Unavailable};
use serde_json::{Value, json};

use crate::claude::{Output, Program, first_line, refused, run_program};
use crate::claude_prompt;
use crate::find::find_program;
use crate::model::{Answer, Model, Piece};
use crate::overflow;
use crate::pictures::Files;
use crate::reach::Reach;

/// How people name it in errors.
const NAME: &str = "Codex";
/// How long one answer may take before the run is stopped.
pub const DEFAULT_TIMEOUT: Duration = Duration::from_secs(180);
/// The runs of this process, so runs side by side in one folder never share a file (ADR 0794).
static RUNS: AtomicU64 = AtomicU64::new(0);

/// Run `run`'s files in the brain's folder: the one its answer is written to, and its schema.
fn files_of(run: u64) -> (String, String) {
    (
        format!("codex-answer-{run}.txt"),
        format!("codex-schema-{run}.json"),
    )
}

/// How hard Codex thinks before each answer unless told otherwise: Eris answers a person who
/// waits, often by voice, and her turns are short steps (#1649).
pub const DEFAULT_EFFORT: &str = "low";

/// Which Codex to run, with which model, and how hard it thinks.
#[derive(Debug, Clone, PartialEq)]
pub struct CodexOptions {
    /// The `codex` program (`find_codex` finds it).
    pub program: PathBuf,
    /// `--model`; `None` keeps Codex's own.
    pub model: Option<String>,
    /// `model_reasoning_effort`; `None` keeps Codex's own.
    pub effort: Option<String>,
    pub timeout: Duration,
}

impl CodexOptions {
    pub fn new(program: impl Into<PathBuf>) -> Self {
        Self {
            program: program.into(),
            model: None,
            effort: Some(DEFAULT_EFFORT.to_owned()),
            timeout: DEFAULT_TIMEOUT,
        }
    }

    pub fn with_model(mut self, model: impl Into<String>) -> Self {
        let model = model.into();
        self.model = (!model.trim().is_empty()).then(|| model.trim().to_owned());
        self
    }

    /// How hard Codex thinks; empty keeps Codex's own (the person's `config.toml`).
    pub fn with_effort(mut self, effort: impl Into<String>) -> Self {
        let effort = effort.into();
        self.effort = (!effort.trim().is_empty()).then(|| effort.trim().to_owned());
        self
    }
}

/// The `codex` program: the first on `path`, else where its installers put it, else the one
/// OpenAI's desktop app carries.
pub fn find_codex(path: Option<OsString>, home: Option<PathBuf>) -> Option<PathBuf> {
    let names: &[&str] = if cfg!(windows) {
        &["codex.exe", "codex.cmd"]
    } else {
        &["codex"]
    };
    find_program(names, path, home)
}

pub(crate) struct Codex {
    options: CodexOptions,
    folder: PathBuf,
    reach: Reach,
}

impl Codex {
    pub(crate) fn new(options: CodexOptions, folder: PathBuf) -> Self {
        Self {
            options,
            folder,
            reach: Reach::default(),
        }
    }

    /// One run of `codex exec`, and what it answered.
    fn run(
        &self,
        tools: &[Value],
        required: bool,
        messages: &[Value],
    ) -> Result<Answer, BrainFailure> {
        let schema = schema(tools, required);
        let (last_name, schema_name) = files_of(RUNS.fetch_add(1, Ordering::Relaxed) + 1);
        let last = self.folder.join(&last_name);
        let schema_file = self.folder.join(&schema_name);
        let _gone = Gone([last.clone(), schema_file.clone()]);
        if let Some(schema) = &schema {
            fs::write(&schema_file, schema).map_err(|e| {
                BrainFailure::Protocol(format!("the schema cannot be written: {e}"))
            })?;
        }
        // Pictures go as files in the brain's folder, named in the prompt and handed to Codex with
        // --image (ADR 0466); they are removed when `files` drops, after the run.
        let (files, messages) =
            Files::write(&self.folder, messages).map_err(BrainFailure::Protocol)?;
        let named = schema.is_some().then_some(schema_name.as_str());
        let mut args = arguments(&self.options, &last_name, named);
        let dash = args.pop();
        for path in &files.paths {
            args.extend(["--image".to_owned(), path.display().to_string()]);
        }
        args.extend(dash);
        let prompt = prompt(tools, &messages);
        let program = Program {
            path: &self.options.program,
            name: NAME,
            timeout: self.options.timeout,
        };
        let output = run_program(&program, &args, &prompt, &self.folder);
        drop(files);
        let output = output?;
        let written = fs::read_to_string(&last).unwrap_or_default();
        read(&output, &written, schema.is_none())
    }
}

impl Model for Codex {
    fn chat(
        &self,
        tools: &[Value],
        required: bool,
        messages: &[Value],
        on: &mut dyn FnMut(Piece<'_>),
    ) -> Result<Answer, BrainFailure> {
        let answer = self.run(tools, required, messages);
        self.reach.seen(&answer);
        let answer = answer?;
        on(Piece::Opened);
        if answer.calls.is_empty() && !answer.text.is_empty() {
            on(Piece::Text(&answer.text));
        }
        Ok(answer)
    }

    fn reachable(&self) -> Result<(), BrainFailure> {
        self.reach.now(NAME, &self.options.program, &self.folder)
    }

    fn address(&self) -> String {
        self.options.program.display().to_string()
    }

    /// It sees a picture handed to it with --image, a file in its folder.
    fn images(&self) -> bool {
        true
    }

    fn window(&self) -> Option<u64> {
        Some(crate::window::PROGRAM_WINDOW)
    }
}

/// A run's files, removed once its answer was read.
struct Gone([PathBuf; 2]);

impl Drop for Gone {
    fn drop(&mut self) {
        for path in &self.0 {
            let _ = fs::remove_file(path);
        }
    }
}

/// The arguments of one answer: a read-only sandbox, so Codex never acts on its own; the answer
/// goes to the file `last`, shaped by the schema in the file `schema`; the prompt is read from
/// stdin (`-`).
pub(crate) fn arguments(options: &CodexOptions, last: &str, schema: Option<&str>) -> Vec<String> {
    let mut args: Vec<String> = [
        "exec",
        "--skip-git-repo-check",
        "--sandbox",
        "read-only",
        "--color",
        "never",
        "--output-last-message",
        last,
    ]
    .map(str::to_owned)
    .into();
    if let Some(schema) = schema {
        args.extend(["--output-schema".to_owned(), schema.to_owned()]);
    }
    if let Some(model) = &options.model {
        args.extend(["--model".to_owned(), model.clone()]);
    }
    if let Some(effort) = &options.effort {
        // One `-c` override, read as TOML: a quoted string.
        let effort = format!("model_reasoning_effort={}", json!(effort));
        args.extend(["-c".to_owned(), effort]);
    }
    args.push("-".to_owned());
    args
}

/// Codex has no system prompt of its own: the instructions come first, then the conversation.
pub(crate) fn prompt(tools: &[Value], messages: &[Value]) -> String {
    let mut text = claude_prompt::system(tools, messages);
    if !tools.is_empty() {
        text.push_str(
            "\n\nAnswer with JSON: `say` is what you tell the person, `calls` the tools to run, \
             each with its `arguments` as one JSON text.",
        );
    }
    text.push_str("\n\nThe conversation:\n");
    text.push_str(&claude_prompt::transcript(messages));
    text
}

/// The answer's schema, in the strict form Codex's structured output takes: every object closed,
/// every property required, and each call's arguments as one JSON text. Without tools, none.
pub(crate) fn schema(tools: &[Value], required: bool) -> Option<String> {
    let names: Vec<&str> = tools
        .iter()
        .filter_map(|t| t["function"]["name"].as_str())
        .collect();
    if names.is_empty() {
        return None;
    }
    let mut calls = json!({
        "type": "array",
        "items": {
            "type": "object",
            "properties": {
                "tool": { "type": "string", "enum": names },
                "arguments": { "type": "string" }
            },
            "required": ["tool", "arguments"],
            "additionalProperties": false
        }
    });
    if required {
        calls["minItems"] = json!(1);
    }
    let schema = json!({
        "type": "object",
        "properties": { "say": { "type": "string" }, "calls": calls },
        "required": ["say", "calls"],
        "additionalProperties": false
    });
    Some(schema.to_string())
}

/// What Codex says when nobody is signed in to it, or the sign-in is no longer good.
const SIGNED_OUT: [&str; 4] = [
    "not logged in",
    "codex login",
    "sign in again",
    "401 unauthorized",
];

/// The last line a run printed as an error.
fn last_error(printed: &str) -> Option<&str> {
    let mut lines = printed.lines().map(str::trim).rev();
    lines.find(|line| {
        line.get(..6)
            .is_some_and(|s| s.eq_ignore_ascii_case("error:"))
    })
}

/// A run's answer: the last message it wrote, as JSON when a schema was asked (`plain` false).
pub(crate) fn read(output: &Output, written: &str, plain: bool) -> Result<Answer, BrainFailure> {
    let written = written.trim();
    if written.is_empty() {
        // What was too long for it (ADR 0893) stands among what else it printed; why it stopped is
        // its last error, after the conversation it prints too.
        let said = overflow::line(&output.stderr)
            .or_else(|| overflow::line(&output.stdout))
            .or_else(|| last_error(&output.stderr))
            .or_else(|| first_line(&output.stderr))
            .or_else(|| first_line(&output.stdout))
            .unwrap_or("it wrote no answer");
        let lower = said.to_ascii_lowercase();
        if lower.contains("unexpected argument") || lower.contains("unknown option") {
            let why = format!("Codex refused an option ({said}); update it");
            return Err(refused(400, BrainErrorCode::InvalidRequest, why));
        }
        if SIGNED_OUT.iter().any(|words| lower.contains(words)) {
            return Err(Unavailable::CodexSignedOut.failure());
        }
        return Err(BrainFailure::Unreachable(format!("Codex stopped: {said}")));
    }
    let (say, calls) = if plain {
        (written.to_owned(), Vec::new())
    } else {
        let structured: Value = serde_json::from_str(written)
            .map_err(|e| BrainFailure::Protocol(format!("Codex's answer is not JSON: {e}")))?;
        claude_prompt::answer(&structured)?
    };
    if say.is_empty() && calls.is_empty() {
        return Err(BrainFailure::Protocol("Codex answered nothing".to_owned()));
    }
    let stop = if calls.is_empty() {
        StopReason::EndTurn
    } else {
        StopReason::ToolCall
    };
    Ok(Answer {
        text: say,
        calls,
        stop,
        used: None,
    })
}

#[cfg(test)]
#[path = "codex_tests.rs"]
mod tests;

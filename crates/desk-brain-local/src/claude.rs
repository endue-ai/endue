//! The person's own Claude Code as a `LocalBrain`'s model (ADR 0109). One `claude -p` in the
//! brain's folder answers a conversation (`claude_stream.rs`, ED-13), or one run each answer: no tools of its own (`--tools ""`), no MCP servers, hooks,
//! skills or CLAUDE.md (`--strict-mcp-config`, `--safe-mode`), no slash commands, nothing saved
//! (`--no-session-persistence`), and permissions that never prompt (`--permission-mode dontAsk`).
//! The desk's tools go in the system prompt and the answer comes back through `--json-schema`
//! (`claude_prompt.rs`); the conversation goes on stdin. It signs in with the person's own Claude
//! account, as their terminal does: Desk holds no key.

use std::ffi::OsString;
use std::path::{Path, PathBuf};

use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use desk_brain::{BrainError, BrainErrorCode, BrainFailure, StopReason};
use serde_json::Value;

use crate::claude_prompt;
use crate::claude_stream::Streams;
use crate::model::{Answer, Model, Piece};
use crate::ollama;
use crate::pictures::Files;
pub(crate) use crate::program::{Output, Program, run_program};

/// How long one answer may take before the run is stopped.
pub const DEFAULT_TIMEOUT: Duration = Duration::from_secs(180);
/// How long a kept process waits for the conversation's next message before it ends (ED-13).
pub const DEFAULT_IDLE: Duration = Duration::from_secs(600);
/// How long a reachability answer is kept, so brain.status does not start a program every time.
const REACH_KEPT: Duration = Duration::from_secs(30);

/// Which Claude Code to run, and with which model.
#[derive(Debug, Clone, PartialEq)]
pub struct ClaudeCodeOptions {
    /// The `claude` program (`find_claude` finds it).
    pub program: PathBuf,
    /// `--model`: an alias (`sonnet`, `haiku`) or a full name; `None` keeps Claude Code's own.
    pub model: Option<String>,
    pub timeout: Duration,
    /// Keep one process for a conversation (ED-13, `claude_stream.rs`); false: one run per answer.
    pub stream: bool,
    /// How long a kept process may wait for the next message before it ends.
    pub idle: Duration,
}

impl ClaudeCodeOptions {
    pub fn new(program: impl Into<PathBuf>) -> Self {
        Self {
            program: program.into(),
            model: None,
            timeout: DEFAULT_TIMEOUT,
            stream: true,
            idle: DEFAULT_IDLE,
        }
    }

    pub fn with_model(mut self, model: impl Into<String>) -> Self {
        let model = model.into();
        self.model = (!model.trim().is_empty()).then(|| model.trim().to_owned());
        self
    }

    pub fn with_timeout(mut self, timeout: Duration) -> Self {
        self.timeout = timeout;
        self
    }

    /// One process for a conversation (the default), or one run per answer.
    pub fn with_stream(mut self, stream: bool) -> Self {
        self.stream = stream;
        self
    }

    pub fn with_idle(mut self, idle: Duration) -> Self {
        self.idle = idle;
        self
    }
}

/// The `claude` program: the first on `path`, else in the folders installers use under `home`
/// and the system's, as an app started from the Finder does not have the terminal's PATH.
pub fn find_claude(path: Option<OsString>, home: Option<PathBuf>) -> Option<PathBuf> {
    let names: &[&str] = if cfg!(windows) {
        &["claude.exe", "claude.cmd"]
    } else {
        &["claude"]
    };
    find_program(names, path, home)
}

/// The first of `names` on `path`, else in the folders installers use under `home` and the
/// system's.
pub(crate) fn find_program(
    names: &[&str],
    path: Option<OsString>,
    home: Option<PathBuf>,
) -> Option<PathBuf> {
    let mut folders: Vec<PathBuf> = path.iter().flat_map(std::env::split_paths).collect();
    if let Some(home) = home {
        for under in [
            ".local/bin",
            ".claude/local",
            ".npm-global/bin",
            ".bun/bin",
            ".volta/bin",
        ] {
            folders.push(home.join(under));
        }
    }
    folders.extend(["/opt/homebrew/bin", "/usr/local/bin"].map(PathBuf::from));
    folders
        .iter()
        .flat_map(|folder| names.iter().map(move |name| folder.join(name)))
        .find(|candidate| candidate.is_file())
}

pub(crate) struct ClaudeCode {
    options: ClaudeCodeOptions,
    folder: PathBuf,
    reached: Mutex<Option<(Instant, bool)>>,
    streams: Arc<Streams>,
}

impl ClaudeCode {
    pub(crate) fn new(options: ClaudeCodeOptions, folder: PathBuf) -> Self {
        Self {
            streams: Streams::new(options.idle),
            options,
            folder,
            reached: Mutex::new(None),
        }
    }

    /// The answer of the conversation's own process (ED-13), given back once it holds the answer.
    fn streamed(
        &self,
        tools: &[Value],
        required: bool,
        messages: &[Value],
    ) -> Result<Answer, BrainFailure> {
        let args = stream_arguments(&self.options, tools, required);
        let place = (self.folder.as_path(), self.options.timeout);
        let program = &self.options.program;
        let (output, lent) = self.streams.answer(program, &args, messages, place)?;
        let answer = read(&output, tools.is_empty())?;
        self.streams
            .keep(lent, &ollama::assistant(&answer.text, &answer.calls));
        Ok(answer)
    }
}

impl Model for ClaudeCode {
    fn chat(
        &self,
        tools: &[Value],
        required: bool,
        messages: &[Value],
        on: &mut dyn FnMut(Piece<'_>),
    ) -> Result<Answer, BrainFailure> {
        // Pictures go as files in the brain's folder, which Claude Code reads (ADR 0466); they are
        // removed when `files` drops, after the run.
        let (files, messages) =
            Files::write(&self.folder, messages).map_err(BrainFailure::Protocol)?;
        let answer = if self.options.stream && files.paths.is_empty() {
            self.streamed(tools, required, &messages)?
        } else {
            // A picture is read with `Read`, which the kept process never has: one run, as before.
            let args = arguments(&self.options, tools, required, !files.paths.is_empty());
            let prompt = claude_prompt::transcript(&messages);
            let output = run(&self.options, &args, &prompt, &self.folder)?;
            drop(files);
            read(&output, tools.is_empty())?
        };
        on(Piece::Opened);
        if answer.calls.is_empty() && !answer.text.is_empty() {
            on(Piece::Text(&answer.text));
        }
        Ok(answer)
    }

    fn reachable(&self) -> Result<(), BrainFailure> {
        let mut reached = self.reached.lock().unwrap_or_else(|p| p.into_inner());
        let fresh = reached.filter(|(at, _)| at.elapsed() < REACH_KEPT);
        let ok = match fresh {
            Some((_, ok)) => ok,
            None => {
                let quick = ClaudeCodeOptions {
                    timeout: Duration::from_secs(15),
                    ..self.options.clone()
                };
                let ok = run(&quick, &["--version".to_owned()], "", &self.folder)
                    .is_ok_and(|output| output.success);
                *reached = Some((Instant::now(), ok));
                ok
            }
        };
        if ok {
            Ok(())
        } else {
            let program = self.options.program.display();
            Err(BrainFailure::Unreachable(format!(
                "Claude Code does not run at {program}"
            )))
        }
    }

    fn address(&self) -> String {
        self.options.program.display().to_string()
    }

    /// It reads a picture from a file in its folder, with its own read-only Read tool.
    fn images(&self) -> bool {
        true
    }

    fn window(&self) -> Option<u64> {
        Some(crate::window::PROGRAM_WINDOW)
    }
}

/// The arguments of one answer. Claude Code never acts on its own: `--tools ""`, or only `Read`
/// when the run has pictures to read in its folder (`read`, ADR 0466).
pub(crate) fn arguments(
    options: &ClaudeCodeOptions,
    tools: &[Value],
    required: bool,
    read: bool,
) -> Vec<String> {
    let own = if read { "Read" } else { "" };
    let mut args: Vec<String> = [
        "-p",
        "--output-format",
        "json",
        "--tools",
        own,
        "--strict-mcp-config",
        "--safe-mode",
        "--disable-slash-commands",
        "--no-session-persistence",
        "--permission-mode",
        "dontAsk",
        "--system-prompt",
    ]
    .map(str::to_owned)
    .into();
    args.push(claude_prompt::system(tools));
    if read {
        args.extend(["--allowedTools".to_owned(), "Read".to_owned()]);
    }
    if let Some(schema) = claude_prompt::schema(tools, required) {
        args.extend(["--json-schema".to_owned(), schema]);
    }
    if let Some(model) = &options.model {
        args.extend(["--model".to_owned(), model.clone()]);
    }
    args
}

/// The arguments of a kept process (ED-13): one run's, reading and printing stream-json.
pub(crate) fn stream_arguments(
    options: &ClaudeCodeOptions,
    tools: &[Value],
    required: bool,
) -> Vec<String> {
    let mut args = arguments(options, tools, required, false);
    if let Some(at) = args.iter().position(|a| a == "--output-format") {
        args[at + 1] = "stream-json".to_owned();
    }
    let stream = ["--input-format", "stream-json", "--verbose"];
    args.splice(1..1, stream.map(str::to_owned));
    args
}

/// Run the program in `folder` with `args`, `stdin` written and closed, until it exits or the
/// options' timeout passes (then it is stopped).
fn run(
    options: &ClaudeCodeOptions,
    args: &[String],
    stdin: &str,
    folder: &Path,
) -> Result<Output, BrainFailure> {
    let program = Program {
        path: &options.program,
        name: "Claude Code",
        timeout: options.timeout,
    };
    run_program(&program, args, stdin, folder)
}

/// A run's output as the model's answer. `plain`: the turn had no tools, so no schema was asked.
pub(crate) fn read(output: &Output, plain: bool) -> Result<Answer, BrainFailure> {
    let parsed = result_of(&output.stdout);
    let Some(result) = parsed else {
        let said = first_line(&output.stderr).unwrap_or("it printed no answer");
        if said.contains("unknown option") {
            let why =
                format!("Claude Code refused an option ({said}); update it with claude update");
            return Err(refused(400, BrainErrorCode::InvalidRequest, why));
        }
        if output.success {
            return Err(BrainFailure::Protocol(format!(
                "Claude Code's output is not JSON: {said}"
            )));
        }
        return Err(BrainFailure::Unreachable(format!(
            "Claude Code stopped: {said}"
        )));
    };
    let text = result["result"]
        .as_str()
        .unwrap_or_default()
        .trim()
        .to_owned();
    if result["is_error"] == true {
        let status = result["api_error_status"]
            .as_u64()
            .and_then(|s| u16::try_from(s).ok());
        let said = if text.is_empty() && status == Some(429) {
            "Claude Code is limiting requests. Try again later or choose another model.".to_owned()
        } else if text.is_empty() {
            "it failed".to_owned()
        } else {
            text
        };
        return Err(match status {
            None => BrainFailure::Unreachable(format!("Claude Code: {said}")),
            Some(500..) => BrainFailure::Unreachable(format!("Claude Code: {said}")),
            Some(429) => refused(429, BrainErrorCode::RateLimited, said),
            Some(401 | 403) => {
                let why =
                    format!("Claude Code is not signed in; run claude in a terminal ({said})");
                refused(401, BrainErrorCode::Internal, why)
            }
            Some(status) => refused(status, BrainErrorCode::Internal, said),
        });
    }
    let (said, calls) = match result.get("structured_output") {
        Some(structured) if !plain && structured.is_object() => claude_prompt::answer(structured)?,
        _ => (text, Vec::new()),
    };
    if said.is_empty() && calls.is_empty() {
        return Err(BrainFailure::Protocol(
            "Claude Code answered nothing".to_owned(),
        ));
    }
    let stop = if !calls.is_empty() {
        StopReason::ToolCall
    } else if result["stop_reason"] == "max_tokens" {
        StopReason::MaxTokens
    } else {
        StopReason::EndTurn
    };
    Ok(Answer {
        text: said,
        calls,
        stop,
    })
}

/// The result object of `--output-format json`: the object itself, or the last `result` of a list.
fn result_of(stdout: &str) -> Option<Value> {
    match serde_json::from_str::<Value>(stdout.trim()).ok()? {
        object @ Value::Object(_) => Some(object),
        Value::Array(items) => items
            .into_iter()
            .rev()
            .find(|item| item["type"] == "result"),
        _ => None,
    }
}

pub(crate) fn first_line(text: &str) -> Option<&str> {
    text.lines().map(str::trim).find(|line| !line.is_empty())
}

pub(crate) fn refused(status: u16, code: BrainErrorCode, message: String) -> BrainFailure {
    BrainFailure::Refused {
        status,
        error: BrainError {
            code,
            message,
            holder: None,
        },
    }
}

#[cfg(test)]
#[path = "claude_tests.rs"]
mod tests;

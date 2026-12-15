//! The desk's own scripts for macOS apps (#1497, ADR 0765): Mail, Notes, Safari and others reached
//! through their scripting interface, JavaScript for Automation (JXA), run by macOS's own
//! `/usr/bin/osascript`, one fixed program and no shell. A [`Script`] is compiled into the desk; no
//! caller sends script text. Its params go as one JSON argument and its answer comes back as one
//! JSON value, at most [`MAX_OUTPUT`] bytes; each script has its own time limit, and a run ends at
//! once when its [`Stop`] is raised.
//!
//! macOS asks the person once per app whether the desk may send it Apple Events. [`Scripting`]
//! tells that answer without asking ([`Consent`]), and asks only when the caller says so, so the
//! desk can say why before macOS's prompt shows. A read never launches an app: a script answers
//! `not_found`, saying the app is not open, when it is closed.
//!
//! [`run_args`], [`answer_of`] and [`failure_of`] are public so the tests on every platform read
//! them; `osascript` runs them, `consent` asks macOS (macOS only), and `fake` stands in for tests
//! here and in the crates above. Windows and Linux have no such apps: `os()` is none there.

pub mod fake;
pub mod osascript;

#[cfg(target_os = "macos")]
mod consent;

use std::time::Duration;

use serde_json::Value;

pub use crate::stop::Stop;
use crate::{Error, ErrorCode};

/// The program that runs the scripts on macOS.
pub const PROGRAM: &str = "/usr/bin/osascript";

/// The most a script may print, in bytes; a longer answer is refused.
pub const MAX_OUTPUT: usize = 1024 * 1024;

/// What every script starts with: `run` takes the params and answers `{ok}` or `{error}`.
const PRELUDE: &str = include_str!("scripting/prelude.js");

/// An app the desk has scripts for.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, PartialOrd, Ord)]
pub enum App {
    Mail,
    Notes,
    Safari,
}

impl App {
    /// Every app, in the order the desk names them.
    pub const ALL: [App; 3] = [App::Mail, App::Notes, App::Safari];

    /// Its bundle identifier, by which macOS keeps the person's answer.
    pub fn bundle(self) -> &'static str {
        match self {
            App::Mail => "com.apple.mail",
            App::Notes => "com.apple.Notes",
            App::Safari => "com.apple.Safari",
        }
    }

    /// Its name as the person sees it.
    pub fn name(self) -> &'static str {
        match self {
            App::Mail => "Mail",
            App::Notes => "Notes",
            App::Safari => "Safari",
        }
    }
}

/// Whether macOS lets the desk send an app Apple Events.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum Consent {
    /// The person allowed it.
    Granted,
    /// The person said no; only System Settings changes it.
    Denied,
    /// macOS never asked: asking shows its prompt.
    NotAsked,
    /// The app is not running, so macOS cannot tell; a read does not start it.
    NotRunning,
}

/// One of the desk's scripts.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Script {
    /// Its name, `<app>.<what>`.
    pub id: &'static str,
    /// The app it reaches.
    pub app: App,
    /// How long it may take before it is stopped.
    pub limit: Duration,
    /// Whether it changes something in the app; a read changes nothing, a read state included.
    pub writes: bool,
    body: &'static str,
}

impl Script {
    /// The same script with another time limit.
    pub const fn limited(self, limit: Duration) -> Self {
        Self { limit, ..self }
    }

    /// The whole script osascript runs: the prelude, then its own `main`.
    pub fn source(&self) -> String {
        format!("{PRELUDE}\n{}", self.body)
    }
}

/// Safari's open tabs: each window's, front window first, with title and URL, and which is in front.
pub const SAFARI_TABS: Script = Script {
    id: "safari.tabs",
    app: App::Safari,
    limit: Duration::from_secs(10),
    writes: false,
    body: include_str!("scripting/safari_tabs.js"),
};

/// Every script the desk has.
pub const SCRIPTS: &[Script] = &[SAFARI_TABS];

/// The apps' scripts and macOS's answer for each app. A failed run is `io_error` with what went
/// wrong; one the app refused for want of consent `permission_denied`; one that reached an app that
/// is not open, or a thing that is not there, `not_found`; one that takes too long `timeout`; one
/// stopped `cancelled`.
pub trait Scripting: Send + Sync {
    /// Whether macOS lets the desk send `app` Apple Events. With `ask`, a person never asked sees
    /// macOS's prompt, and the call waits for their answer.
    fn consent(&self, app: App, ask: bool) -> Result<Consent, Error>;
    /// Run `script` with `params` until it answers, its limit passes or `stop` is raised.
    fn run(&self, script: &Script, params: &Value, stop: &Stop) -> Result<Value, Error>;
}

/// macOS's apps; none on any other platform.
pub fn os() -> Option<Box<dyn Scripting>> {
    #[cfg(target_os = "macos")]
    {
        Some(Box::new(osascript::Osascript::default()))
    }
    #[cfg(not(target_os = "macos"))]
    {
        None
    }
}

/// The arguments that run `script` with `params`: JavaScript, the whole source as one statement,
/// and the params as the one argument `run` gets.
pub fn run_args(script: &Script, params: &Value) -> Vec<String> {
    vec![
        "-l".to_owned(),
        "JavaScript".to_owned(),
        "-e".to_owned(),
        script.source(),
        params.to_string(),
    ]
}

/// What a script that ended printed: `{"ok": value}` is its answer, `{"error": {code, message}}`
/// the failure it reported.
pub fn answer_of(printed: &[u8]) -> Result<Value, Error> {
    if printed.len() > MAX_OUTPUT {
        let why = format!("the script answered more than {MAX_OUTPUT} bytes");
        return Err(Error::new(ErrorCode::IoError, why));
    }
    let text = String::from_utf8_lossy(printed);
    let answer: Value = serde_json::from_str(text.trim()).map_err(|_| {
        Error::new(
            ErrorCode::IoError,
            "the script answered something that is not JSON",
        )
    })?;
    if let Some(value) = answer.get("ok") {
        return Ok(value.clone());
    }
    let failure = &answer["error"];
    let message = failure["message"].as_str().unwrap_or("the script failed");
    let code = match failure["code"].as_str() {
        Some("denied" | "not-asked") => ErrorCode::PermissionDenied,
        Some("not-running" | "not-found") => ErrorCode::NotFound,
        Some("invalid") => ErrorCode::InvalidParams,
        Some("timeout") => ErrorCode::Timeout,
        Some("cancelled") => ErrorCode::Cancelled,
        _ => ErrorCode::IoError,
    };
    Err(Error::new(code, message))
}

/// The failure of a run osascript itself reported on stderr (its script did not catch it), by the
/// Apple Event error number at the end of its line, as in `execution error: Error: Application
/// isn't running. (-600)`.
pub fn failure_of(said: &str) -> Error {
    let line = said.lines().map(str::trim).find(|l| !l.is_empty());
    let line = line.unwrap_or("osascript ended in failure");
    let number = line
        .strip_suffix(')')
        .and_then(|rest| rest.rsplit_once('('))
        .and_then(|(_, number)| number.parse::<i32>().ok());
    let code = match number {
        Some(-1743 | -1744) => ErrorCode::PermissionDenied,
        Some(-600 | -609 | -1728 | -1719 | -2700) => ErrorCode::NotFound,
        Some(-1712) => ErrorCode::Timeout,
        Some(-128) => ErrorCode::Cancelled,
        _ => ErrorCode::IoError,
    };
    Error::new(code, format!("{PROGRAM}: {line}"))
}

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
    Chrome,
    Edge,
    Brave,
    Arc,
    Whale,
    Vivaldi,
}

impl App {
    /// Every app, in the order the desk names them.
    pub const ALL: [App; 9] = [
        App::Mail,
        App::Notes,
        App::Safari,
        App::Chrome,
        App::Edge,
        App::Brave,
        App::Arc,
        App::Whale,
        App::Vivaldi,
    ];

    /// Its bundle identifier, by which macOS keeps the person's answer.
    pub fn bundle(self) -> &'static str {
        match self {
            App::Mail => "com.apple.mail",
            App::Notes => "com.apple.Notes",
            App::Safari => "com.apple.Safari",
            App::Chrome => "com.google.Chrome",
            App::Edge => "com.microsoft.edgemac",
            App::Brave => "com.brave.Browser",
            App::Arc => "company.thebrowser.Browser",
            App::Whale => "com.naver.Whale",
            App::Vivaldi => "com.vivaldi.Vivaldi",
        }
    }

    /// Its name as the person sees it.
    pub fn name(self) -> &'static str {
        match self {
            App::Mail => "Mail",
            App::Notes => "Notes",
            App::Safari => "Safari",
            App::Chrome => "Google Chrome",
            App::Edge => "Microsoft Edge",
            App::Brave => "Brave Browser",
            App::Arc => "Arc",
            App::Whale => "Whale",
            App::Vivaldi => "Vivaldi",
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
    /// What the app's scripts share, between the prelude and the body.
    helpers: &'static str,
    body: &'static str,
}

impl Script {
    /// The same script with another time limit.
    pub const fn limited(self, limit: Duration) -> Self {
        Self { limit, ..self }
    }

    /// The same script for another app that answers it, which its params name.
    pub const fn of(self, app: App) -> Self {
        Self { app, ..self }
    }

    /// The whole script osascript runs: the prelude, its app's helpers, then its own `main`.
    pub fn source(&self) -> String {
        format!("{PRELUDE}\n{}\n{}", self.helpers, self.body)
    }
}

/// What Mail's scripts share.
const MAIL: &str = include_str!("scripting/mail.js");
/// What the scripts that write a message in Mail share, after [`MAIL`].
const MAIL_WRITES: &str = concat!(
    include_str!("scripting/mail.js"),
    "\n",
    include_str!("scripting/mail_compose.js")
);
/// What Notes' scripts share.
const NOTES: &str = include_str!("scripting/notes.js");

/// Safari's open tabs: each window's, front window first, with title and URL, and which is in front.
pub const SAFARI_TABS: Script = Script {
    id: "safari.tabs",
    app: App::Safari,
    limit: Duration::from_secs(10),
    writes: false,
    helpers: "",
    body: include_str!("scripting/safari_tabs.js"),
};

/// One Safari tab's title, URL and page text, the front tab when none is named.
pub const SAFARI_READ: Script = Script {
    id: "safari.read",
    app: App::Safari,
    limit: Duration::from_secs(15),
    writes: false,
    helpers: "",
    body: include_str!("scripting/safari_read.js"),
};

/// The open tabs of Chrome, or with [`Script::of`] of a browser that answers as Chrome does: Edge,
/// Brave, Arc, Whale, Vivaldi. Its params' `bundle` and `name` are that browser's.
pub const BROWSER_TABS: Script = Script {
    id: "browser.tabs",
    app: App::Chrome,
    limit: Duration::from_secs(15),
    writes: false,
    helpers: "",
    body: include_str!("scripting/browser_tabs.js"),
};

/// Mail's newest messages in a mailbox (the inbox of every account by default), filtered.
pub const MAIL_FIND: Script = Script {
    id: "mail.find",
    app: App::Mail,
    limit: Duration::from_secs(30),
    writes: false,
    helpers: MAIL,
    body: include_str!("scripting/mail_find.js"),
};

/// One of Mail's messages: who, when, subject, plain text and attachments' names.
pub const MAIL_READ: Script = Script {
    id: "mail.read",
    app: App::Mail,
    limit: Duration::from_secs(20),
    writes: false,
    helpers: MAIL,
    body: include_str!("scripting/mail_read.js"),
};

/// Mail's inbox for the built-in connector `desk.apple-mail` (ADR 0818): the newest messages of
/// every account's inbox, the newest of them with their text. Reads only.
pub const MAIL_INBOX: Script = Script {
    id: "mail.inbox",
    app: App::Mail,
    limit: Duration::from_secs(60),
    writes: false,
    helpers: MAIL,
    body: include_str!("scripting/mail_inbox.js"),
};

/// A new message, with files, opened in Mail for the person to send; never sent here.
pub const MAIL_DRAFT: Script = Script {
    id: "mail.draft",
    app: App::Mail,
    limit: Duration::from_secs(30),
    writes: true,
    helpers: MAIL_WRITES,
    body: include_str!("scripting/mail_draft.js"),
};

/// A message, with files, sent from Mail once the person said so (ADR 0950).
pub const MAIL_SEND: Script = Script {
    id: "mail.send",
    app: App::Mail,
    limit: Duration::from_secs(60),
    writes: true,
    helpers: MAIL_WRITES,
    body: include_str!("scripting/mail_send.js"),
};

/// The files a message carries, saved to a folder in Downloads.
pub const MAIL_SAVE: Script = Script {
    id: "mail.save",
    app: App::Mail,
    limit: Duration::from_secs(60),
    writes: true,
    helpers: MAIL,
    body: include_str!("scripting/mail_save.js"),
};

/// Notes' most recently changed notes, by text, in a folder or all.
pub const NOTES_FIND: Script = Script {
    id: "notes.find",
    app: App::Notes,
    limit: Duration::from_secs(20),
    writes: false,
    helpers: NOTES,
    body: include_str!("scripting/notes_find.js"),
};

/// One note's title, folder and text.
pub const NOTES_READ: Script = Script {
    id: "notes.read",
    app: App::Notes,
    limit: Duration::from_secs(15),
    writes: false,
    helpers: NOTES,
    body: include_str!("scripting/notes_read.js"),
};

/// A new note in a folder, Notes' default one when none is named.
pub const NOTES_ADD: Script = Script {
    id: "notes.add",
    app: App::Notes,
    limit: Duration::from_secs(15),
    writes: true,
    helpers: NOTES,
    body: include_str!("scripting/notes_add.js"),
};

/// Every script the desk has.
pub const SCRIPTS: &[Script] = &[
    SAFARI_TABS,
    SAFARI_READ,
    BROWSER_TABS,
    MAIL_FIND,
    MAIL_READ,
    MAIL_INBOX,
    MAIL_DRAFT,
    MAIL_SEND,
    MAIL_SAVE,
    NOTES_FIND,
    NOTES_READ,
    NOTES_ADD,
];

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
    /// Open `app` behind the windows the person is using, for a step they asked for (connecting
    /// Mail, ADR 0818); a read never opens one. Answers once macOS was asked to open it.
    fn launch(&self, app: App) -> Result<(), Error> {
        let why = format!("{} cannot be opened here", app.name());
        Err(Error::new(ErrorCode::Unsupported, why))
    }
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

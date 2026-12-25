//! What the shell and the boot report (ADR 0431): a line has a channel, a level, a sentence and
//! fields, and goes to the core's log. `desk log` shows the sentence without the fields, so it is
//! whole without them.
//!
//! Saying a line never waits for the disk or the core, and never panics: a thread of its own writes
//! it (`reports.rs`). A line said before there is a core waits for it. A start that ends without one
//! leaves its lines in `logs/start.log`. A line that repeats is limited, and counted (`limit.rs`). A
//! development build prints each line too, and so does a process that starts no desk.

mod limit;
mod reports;

use std::io::Write as _;
use std::panic::Location;
use std::sync::LazyLock;
use std::time::{Duration, Instant};

use desk_bridge::LogLevel;
use serde_json::{Map, Value};

pub use reports::{Reports, Starting};

/// How long the end of a process waits for its last lines ([`Reports::flush`]): long enough to write
/// them, and too short to keep the person waiting for a disk that does not answer.
pub const END: Duration = Duration::from_millis(500);

/// Who a line is from, as the log names it. No name has a dot, so none is an app's.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Channel {
    /// The desk's composition: what `boot` starts, and what starts a desk again.
    Boot,
    /// The shell: its windows, its menus, its services.
    Shell,
    /// The main window's GPU, its scene and the thread that draws it.
    Compositor,
    /// The pages that are rendered off screen.
    WebHost,
}

impl Channel {
    pub fn name(self) -> &'static str {
        match self {
            Self::Boot => "boot",
            Self::Shell => "shell",
            Self::Compositor => "compositor",
            Self::WebHost => "web-host",
        }
    }

    /// Something happened, and nothing is wrong.
    #[track_caller]
    pub fn info(self, message: impl Into<String>) -> Line<'static> {
        reports().line(self, LogLevel::Info, message)
    }

    /// Something does not work, or not as it was asked to, and the desk goes on without it.
    #[track_caller]
    pub fn warn(self, message: impl Into<String>) -> Line<'static> {
        reports().line(self, LogLevel::Warn, message)
    }

    /// Something failed that the desk, or a window of it, needs.
    #[track_caller]
    pub fn error(self, message: impl Into<String>) -> Line<'static> {
        reports().line(self, LogLevel::Error, message)
    }
}

/// This process's reports. An environment variable whose value does not parse is one of them.
pub fn reports() -> &'static Reports {
    static REPORTS: LazyLock<Reports> = LazyLock::new(|| {
        desk_env::say_with(|name, line| Channel::Boot.warn(line).about("variable", name).say());
        Reports::new(cfg!(debug_assertions))
    });
    &REPORTS
}

/// Relay this process's stdout and stderr, so that printing never waits for whoever reads them (ADR
/// 0731): the desk's IO thread and bridge workers print. Call it before CEF starts, so that the
/// processes it starts print into the relay too.
pub fn keep_output_flowing() -> usize {
    desk_sys::stdio::relay()
}

/// Print `text` to stderr, and only there: what must be there, or must not be in the log. Where that
/// is, the code says why. It does not panic where stderr is closed, as `eprintln!` does.
pub fn terminal(text: impl std::fmt::Display) {
    let _ = writeln!(std::io::stderr(), "{text}");
}

/// A line to say.
#[must_use = "nothing is said until `say`"]
pub struct Line<'a> {
    reports: &'a Reports,
    place: &'static Location<'static>,
    channel: Channel,
    level: LogLevel,
    message: String,
    fields: Map<String, Value>,
    subject: Option<String>,
    fatal: bool,
}

impl Line<'_> {
    /// With `value` as its field `name`. A secret's value is masked, by its name, as any field's is.
    pub fn field(mut self, name: &str, value: impl Into<Value>) -> Self {
        self.fields.insert(name.to_owned(), value.into());
        self
    }

    /// The line is about `subject`, its field `name`, such as a surface. The line for one subject
    /// does not count against another's few lines a minute.
    pub fn about(mut self, name: &str, subject: &str) -> Self {
        self.subject = Some(subject.to_owned());
        self.field(name, subject)
    }

    /// The process ends after this line: it is never left out, and a release build prints it too.
    pub fn fatal(mut self) -> Self {
        self.fatal = true;
        self
    }

    pub fn say(self) {
        self.say_at(Instant::now());
    }

    /// [`Line::say`] as if it were `now`, for what is limited by the minute.
    pub fn say_at(self, now: Instant) {
        let reports = self.reports;
        reports.say(self, now);
    }
}

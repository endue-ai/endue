//! Local crash reports (#322). A panic hook (`install_hook`) and the webview's uncaught errors
//! (`Report::webview`) write `<data>/crashes/<timestamp>.json`: the version, the OS, the message, a
//! backtrace and the apps that were on, with every path under the person's home as `~` and long
//! text cut. A run that ended without quitting leaves nothing to write with, so the next start
//! writes its `exit` report (`Report::exit`, ADR 0187). A start that cannot go on leaves a `start`
//! report (`Report::start`). `desk doctor --last-crash` prints the newest; the next start takes it
//! once (`take_unseen`) to show a notice. A report also says what the computer is (`Device`, ADR
//! 0826). Nothing leaves the computer until the person allows it on that notice; from then on the
//! app sends each new report to endue (`upload`, `specs/crash/v0`).

mod device;
mod id;
mod redact;
#[cfg(test)]
mod storage_tests;
mod time;
mod upload;

use std::fs;
use std::io::{self, Write};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::SystemTime;

use serde::{Deserialize, Serialize};
use serde_json::Value;

pub use device::{Device, Live};
pub use redact::{BACKTRACE_MAX, MESSAGE_MAX, cut, redact};
pub use upload::{ENDPOINT, Outcome, Sent, Upload};

/// The report format, `Report` in `specs/crash/v0`.
pub const SCHEMA: u32 = 1;
/// The most reports kept; older ones go when a new one is written.
pub const KEEP: usize = 20;
/// The folder under the data folder, and the file that names the newest report already shown.
pub const FOLDER: &str = "crashes";
const SEEN: &str = ".seen";

/// One crash, as written to disk.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Report {
    pub schema: u32,
    /// 32 hex digits no other report shares, so the platform stores a report sent twice once. A
    /// report written before reports had one has none.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub id: Option<String>,
    /// `panic` (the Rust side), `webview` (an uncaught error in the shell's window), `exit` (a run
    /// that ended without quitting, written by the next start) or `start` (a start that could not
    /// go on).
    pub kind: String,
    pub at: String,
    pub version: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub commit: Option<String>,
    pub os: String,
    pub arch: String,
    pub message: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub location: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub thread: Option<String>,
    pub backtrace: Vec<String>,
    pub apps: Vec<String>,
    /// The computer, when the app had read it by then.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub device: Option<Device>,
}

/// What a report says about the desk, set once at start; the apps are refreshed as they change,
/// and the computer is read once, after start.
#[derive(Debug, Default)]
pub struct Context {
    pub version: String,
    pub commit: Option<String>,
    /// The person's home folder, which reports never name.
    pub home: Option<String>,
    apps: Mutex<Vec<String>>,
    device: Mutex<Option<Device>>,
    live: OnceLock<Live>,
}

impl Context {
    pub fn new(version: &str, commit: Option<&str>, home: Option<&Path>) -> Self {
        Self {
            version: version.to_owned(),
            commit: commit.map(str::to_owned),
            home: home.map(|h| h.display().to_string()),
            ..Self::default()
        }
    }

    /// The ids of the apps that are on now.
    pub fn set_apps(&self, ids: Vec<String>) {
        if let Ok(mut apps) = self.apps.lock() {
            *apps = ids;
        }
    }

    /// The apps, without waiting: a panic while the list is being set reports none.
    fn apps_now(&self) -> Vec<String> {
        self.apps.try_lock().map(|p| p.clone()).unwrap_or_default()
    }

    /// What the computer is, as the app read it.
    pub fn set_device(&self, device: Device) {
        if let Ok(mut kept) = self.device.lock() {
            *kept = Some(device);
        }
    }

    pub fn has_device(&self) -> bool {
        self.device.try_lock().is_ok_and(|kept| kept.is_some())
    }

    /// What reads the fields that change into the device as each report is written; set once.
    pub fn set_live(&self, live: Live) {
        let _ = self.live.set(live);
    }

    /// The device as it is now, without waiting: none while it is being set.
    fn device_now(&self) -> Option<Device> {
        let mut device = self.device.try_lock().ok()?.clone()?;
        if let Some(live) = self.live.get() {
            live(&mut device);
        }
        Some(device)
    }
}

impl Report {
    fn new(kind: &str, message: &str, backtrace: Vec<String>, context: &Context) -> Self {
        let home = context.home.as_deref();
        Self {
            schema: SCHEMA,
            id: Some(id::random()),
            kind: kind.to_owned(),
            at: time::rfc3339(SystemTime::now()),
            version: context.version.clone(),
            commit: context.commit.clone(),
            os: std::env::consts::OS.to_owned(),
            arch: std::env::consts::ARCH.to_owned(),
            message: cut(&redact(message, home), MESSAGE_MAX),
            location: None,
            thread: None,
            backtrace: backtrace
                .iter()
                .filter(|line| !line.trim().is_empty())
                .take(BACKTRACE_MAX)
                .map(|line| cut(&redact(line, home), MESSAGE_MAX))
                .collect(),
            apps: context.apps_now(),
            device: context.device_now(),
        }
    }

    /// A Rust panic: its message, where it happened, on which thread, and the backtrace.
    pub fn panic(
        message: &str,
        location: Option<&str>,
        thread: Option<&str>,
        backtrace: &str,
        context: &Context,
    ) -> Self {
        let lines = backtrace.lines().map(str::to_owned).collect();
        let mut report = Self::new("panic", message, lines, context);
        report.location = location.map(|l| redact(l, context.home.as_deref()));
        report.thread = thread.map(str::to_owned);
        report
    }

    /// An uncaught error or rejection in the shell's window: its message and JavaScript stack.
    pub fn webview(message: &str, stack: &str, context: &Context) -> Self {
        let lines = stack.lines().map(str::to_owned).collect();
        Self::new("webview", message, lines, context)
    }

    /// This start could not go on: what is missing, and what the person can do.
    pub fn start(message: &str, context: &Context) -> Self {
        Self::new("start", message, Vec::new(), context)
    }

    /// The run that started at `started` as process `pid` ended without quitting, after its ready
    /// line or before it: written by the next start, since a kill or a signal lets nothing write.
    pub fn exit(started: &str, pid: u32, ready: bool, context: &Context) -> Self {
        let when = if ready { "" } else { " before it was ready," };
        let mut message = format!(
            "The desk that started at {started} (process {pid}) ended{when} without quitting: it was killed, or it crashed where no report could be written."
        );
        if cfg!(target_os = "macos") {
            message.push_str(
                " macOS keeps its own crash reports in ~/Library/Logs/DiagnosticReports.",
            );
        }
        Self::new("exit", &message, Vec::new(), context)
    }
}

/// The crash reports of one data folder.
#[derive(Debug, Clone)]
pub struct Crashes {
    dir: PathBuf,
}

impl Crashes {
    pub fn in_data(data: &Path) -> Self {
        Self {
            dir: data.join(FOLDER),
        }
    }

    pub fn dir(&self) -> &Path {
        &self.dir
    }

    /// Write `report` as a new file and keep the newest `KEEP`.
    pub fn write(&self, report: &Report) -> io::Result<PathBuf> {
        self.write_at(report, SystemTime::now())
    }

    fn write_at(&self, report: &Report, now: SystemTime) -> io::Result<PathBuf> {
        let mut bytes = serde_json::to_vec_pretty(report).map_err(io::Error::other)?;
        bytes.push(b'\n');
        fs::create_dir_all(&self.dir)?;
        // Different processes can report to the same app data directory at once.
        let lock = fs::OpenOptions::new()
            .read(true)
            .write(true)
            .create(true)
            .truncate(false)
            .open(self.dir.join(".write.lock"))?;
        lock.lock()?;

        let stamp = time::stamp(now);
        let latest = self
            .names()
            .iter()
            .rev()
            .map(|n| order(n))
            .find(|(t, _)| t == &stamp);
        let name = match latest {
            Some((_, n)) => {
                let next = n
                    .checked_add(1)
                    .ok_or_else(|| io::Error::other("report sequence exhausted"))?;
                format!("{stamp}-{next}.json")
            }
            None => format!("{stamp}.json"),
        };
        let path = self.dir.join(name);
        // Readers only open published JSON. A later writer replaces an interrupted staging file.
        let pending = self.dir.join(".pending");
        match fs::remove_file(&pending) {
            Err(e) if e.kind() != io::ErrorKind::NotFound => return Err(e),
            _ => {}
        }
        fs::File::create_new(&pending)?.write_all(&bytes)?;
        fs::rename(pending, &path)?;
        for old in self.names().iter().rev().skip(KEEP) {
            let _ = fs::remove_file(self.dir.join(old));
        }
        Ok(path)
    }

    /// The report file names, oldest first.
    fn names(&self) -> Vec<String> {
        let mut names: Vec<String> = fs::read_dir(&self.dir)
            .into_iter()
            .flatten()
            .filter_map(|entry| entry.ok()?.file_name().into_string().ok())
            .filter(|name| name.ends_with(".json"))
            .collect();
        names.sort_by_key(|name| order(name));
        names
    }

    pub fn count(&self) -> usize {
        self.names().len()
    }

    /// The newest report: its file and what it holds, as JSON.
    pub fn newest(&self) -> Option<(PathBuf, Value)> {
        let name = self.names().pop()?;
        let path = self.dir.join(&name);
        let value = serde_json::from_str(&fs::read_to_string(&path).ok()?).ok()?;
        Some((path, value))
    }

    /// Whether a `panic` report was written at `at` or later: a run that panicked has its report.
    pub fn panicked_since(&self, at: SystemTime) -> bool {
        let from = (time::stamp(at), 0);
        self.names()
            .iter()
            .filter(|name| order(name) >= from)
            .filter_map(|name| fs::read_to_string(self.dir.join(name)).ok())
            .filter_map(|text| serde_json::from_str::<Value>(&text).ok())
            .any(|report| report["kind"] == "panic")
    }

    /// The newest report when it was not shown yet, marked shown; then nothing until a newer one.
    pub fn take_unseen(&self) -> Option<Value> {
        let name = self.names().pop()?;
        let seen = fs::read_to_string(self.dir.join(SEEN)).unwrap_or_default();
        if !seen.trim().is_empty() && order(&name) <= order(seen.trim()) {
            return None;
        }
        let _ = fs::write(self.dir.join(SEEN), &name);
        serde_json::from_str(&fs::read_to_string(self.dir.join(&name)).ok()?).ok()
    }
}

/// A file name's place in time: its stamp, then the clash number.
fn order(name: &str) -> (String, u32) {
    let stem = name.trim_end_matches(".json");
    match stem.split_once('-') {
        Some((stamp, n)) => (stamp.to_owned(), n.parse().unwrap_or(0)),
        None => (stem.to_owned(), 0),
    }
}

/// Write a report for every panic in `data`, then run the hook that was there before.
pub fn install_hook(data: PathBuf, context: Arc<Context>) {
    let crashes = Crashes::in_data(&data);
    let previous = std::panic::take_hook();
    std::panic::set_hook(Box::new(move |info| {
        let message = info
            .payload()
            .downcast_ref::<&str>()
            .map(|s| (*s).to_owned())
            .or_else(|| info.payload().downcast_ref::<String>().cloned())
            .unwrap_or_else(|| "a panic with no message".to_owned());
        let location = info
            .location()
            .map(|l| format!("{}:{}:{}", l.file(), l.line(), l.column()));
        let current = std::thread::current();
        let backtrace = std::backtrace::Backtrace::force_capture().to_string();
        let report = Report::panic(
            &message,
            location.as_deref(),
            current.name(),
            &backtrace,
            &context,
        );
        if let Err(why) = crashes.write(&report) {
            eprintln!("endue could not write the crash report ({})", why.kind());
        }
        previous(info);
    }));
}

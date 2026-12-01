//! What the shell and the boot report (#917, ADR 0431): in the core's log once there is one, in a
//! file of its own when a start ends without one, and never without a limit.

use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::Arc;
use std::time::{Duration, Instant};

use desk_boot::report::{Channel, Reports};
use desk_bridge::{LogEntry, LogLevel};
use desk_core::{Core, Roots};
use serde_json::json;

#[path = "reports/bounds.rs"]
mod bounds;

const SOON: Duration = Duration::from_secs(10);
const MINUTE: Duration = Duration::from_secs(60);

/// A data folder, for as long as this is.
struct Data(PathBuf);

impl Data {
    fn new(test: &str) -> Data {
        let data = std::env::temp_dir().join(format!("desk-reports-{test}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&data);
        Data(data)
    }

    fn core(&self) -> Arc<Core> {
        let home = self.0.clone();
        Arc::new(Core::new(Roots { home }).with_log_dir(self.0.join("logs")))
    }

    fn text(&self, file: &str) -> String {
        fs::read_to_string(self.0.join("logs").join(file)).unwrap_or_default()
    }

    fn entries(&self, file: &str) -> Vec<LogEntry> {
        let text = self.text(file);
        text.lines()
            .map(|line| serde_json::from_str(line).expect("an entry"))
            .collect()
    }
}

impl Drop for Data {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}

fn said(entries: &[LogEntry]) -> Vec<(&str, LogLevel, &str)> {
    entries
        .iter()
        .map(|e| (e.channel.as_str(), e.level, e.message.as_str()))
        .collect()
}

#[test]
fn a_line_said_before_the_core_is_in_its_log_once_it_is() {
    let data = Data::new("early");
    let reports = Reports::new(false);
    let starting = reports.start(&data.0);
    reports
        .line(Channel::Boot, LogLevel::Warn, "said first")
        .say();
    reports
        .line(Channel::Shell, LogLevel::Info, "said second")
        .field("tray", false)
        .say();
    assert!(reports.flush(SOON), "there is no log to wait for");
    assert_eq!(data.text("desk.log"), "");

    let core = data.core();
    core.log(LogLevel::Info, "the core's own", None);
    reports.connect(&core);
    reports
        .line(Channel::Compositor, LogLevel::Error, "said last")
        .say();
    assert!(reports.flush(SOON));
    drop(starting);

    let log = data.entries("desk.log");
    assert_eq!(
        said(&log),
        [
            ("core", LogLevel::Info, "the core's own"),
            ("boot", LogLevel::Warn, "said first"),
            ("shell", LogLevel::Info, "said second"),
            ("compositor", LogLevel::Error, "said last"),
        ]
    );
    // Each is stamped as it is written, and one that waited says when it was said.
    assert!(log.is_sorted_by_key(|entry| entry.at.clone()));
    for early in &log[1..3] {
        let fields = early.fields.as_ref().expect("when it was said");
        let at = fields["saidAt"].as_str().expect("a time");
        assert_eq!(at.len(), log[0].at.len(), "{at}");
        assert!(at <= log[0].at.as_str(), "{at}");
    }
    assert_eq!(log[2].fields.as_ref().unwrap()["tray"], false);
    assert_eq!(log[3].fields, None, "it did not wait");
    assert_eq!(data.text("start.log"), "", "the start did not fail");
}

#[test]
fn a_start_that_fails_leaves_its_lines_in_a_file() {
    let data = Data::new("fails");
    let fail = |why: &str| {
        let reports = Reports::new(false);
        let starting = reports.start(&data.0);
        let line = reports.line(Channel::Shell, LogLevel::Warn, "starting anyway");
        line.field("instance", "busy").say();
        reports.line(Channel::Shell, LogLevel::Error, why).say();
        drop(starting);
    };
    fail("no event loop");
    let left = data.entries("start.log");
    assert_eq!(
        said(&left),
        [
            ("shell", LogLevel::Warn, "starting anyway"),
            ("shell", LogLevel::Error, "no event loop"),
        ]
    );
    assert_eq!(left[0].fields.as_ref().unwrap()["instance"], "busy");
    assert_eq!(left[0].at.len(), "2026-12-01T00:00:00.000Z".len());
    assert_eq!(data.text("desk.log"), "", "there was no core");

    // The next one that fails takes its place. One that says nothing leaves it, and so does one
    // that is no desk's.
    fail("the files are missing");
    let last = data.text("start.log");
    assert!(last.contains("the files are missing") && !last.contains("no event loop"));
    drop(Reports::new(false).start(&data.0));
    let reports = Reports::new(false);
    let starting = reports.start(&data.0);
    reports
        .line(Channel::Shell, LogLevel::Info, "not a desk")
        .say();
    starting.no_desk();
    assert_eq!(data.text("start.log"), last);
}

#[test]
fn a_start_that_fails_leaves_its_newest_lines_up_to_a_megabyte() {
    let data = Data::new("long");
    let reports = Reports::new(false);
    let starting = reports.start(&data.0);
    let (start, long) = (Instant::now(), "x".repeat(20_000));
    for n in 0..400 {
        let line = reports.line(Channel::Boot, LogLevel::Info, format!("{n} {long}"));
        line.say_at(start + MINUTE * n);
    }
    drop(starting);
    let size = data.text("start.log").len();
    assert!((900_000..=1_000_000).contains(&size), "{size} bytes");
    let left = data.entries("start.log");
    assert!(
        left.iter()
            .all(|entry| entry.message.chars().count() <= 8_000)
    );
    let first = 400 - left.len();
    for (n, entry) in (first..).zip(&left) {
        assert!(entry.message.starts_with(&format!("{n} x")));
    }
}

#[test]
fn a_line_that_repeats_is_counted() {
    let data = Data::new("repeats");
    let (core, reports) = (data.core(), Reports::new(false));
    reports.connect(&core);
    let start = Instant::now();
    let fails = |surface: &str, after: Duration| {
        reports
            .line(Channel::WebHost, LogLevel::Warn, "a frame failed")
            .about("surface", surface)
            .say_at(start + after);
    };
    // Fifty times a second for three minutes: three lines in any minute.
    for frame in 0..3 * 3_000 {
        fails("notes", Duration::from_millis(20) * frame);
    }
    assert!(reports.flush(SOON));
    let log = data.entries("desk.log");
    assert_eq!(log.len(), 9);
    let counts = |entry: &LogEntry| entry.fields.as_ref()?.get("leftOut")?.as_u64();
    let left_out: Vec<_> = log.iter().map(counts).collect();
    let (none, many) = (None, Some(2_997));
    assert_eq!(
        left_out,
        [none, none, none, many, none, none, many, none, none]
    );
    for (entry, left_out) in log.iter().zip(left_out) {
        assert_eq!(entry.fields.as_ref().unwrap()["surface"], "notes");
        let counted = entry.message.contains("2997 more");
        assert_eq!(counted, left_out.is_some(), "{}", entry.message);
    }

    // A hundred surfaces at once: thirty lines from one place. Another place is not held back.
    let later = MINUTE * 10;
    for n in 0..100 {
        fails(&format!("surface {n}"), later);
    }
    let other = reports.line(Channel::WebHost, LogLevel::Warn, "another place");
    other.say_at(start + later);
    assert!(reports.flush(SOON));
    let log = data.entries("desk.log");
    let (since, last) = (&log[9..], &log[log.len() - 1]);
    assert_eq!(since.len(), 31);
    assert_eq!(
        (last.message.as_str(), counts(last)),
        ("another place", None)
    );
}

#[test]
fn only_the_first_core_gets_the_lines() {
    let (data, other) = (Data::new("first"), Data::new("second"));
    let (core, second, reports) = (data.core(), other.core(), Reports::new(false));
    reports.connect(&core);
    reports.connect(&second);
    let start = Instant::now();
    for n in 0..30 {
        let line = reports.line(Channel::Boot, LogLevel::Info, format!("line {n}"));
        line.say_at(start + MINUTE * n);
        assert!(reports.flush(SOON));
    }
    assert_eq!(data.entries("desk.log").len(), 30);
    assert_eq!(other.text("desk.log"), "");
}

/// An app's id has a dot.
#[test]
fn no_channel_has_an_apps_name() {
    use Channel::{Boot, Compositor, Shell, WebHost};
    let names = [Boot, Shell, Compositor, WebHost].map(Channel::name);
    assert_eq!(names, ["boot", "shell", "compositor", "web-host"]);
}

#[test]
fn a_secret_field_is_masked() {
    for fails in [false, true] {
        let data = Data::new(if fails { "secret-start" } else { "secret-log" });
        let reports = Reports::new(false);
        let starting = reports.start(&data.0);
        reports
            .line(Channel::Boot, LogLevel::Warn, "the account is refused")
            .field("accessToken", "t0ken")
            .field("answer", json!({ "password": "hunter2", "status": 401 }))
            .say();
        let core = (!fails).then(|| data.core());
        if let Some(core) = &core {
            reports.connect(core);
            assert!(reports.flush(SOON));
        }
        drop(starting);

        let file = if fails { "start.log" } else { "desk.log" };
        let text = data.text(file);
        assert!(
            !text.contains("t0ken") && !text.contains("hunter2"),
            "{text}"
        );
        let entries = data.entries(file);
        let fields = entries[0].fields.as_ref().unwrap();
        assert_eq!(fields["accessToken"], "***");
        let answer = json!({ "password": "***", "status": 401 });
        assert_eq!(fields["answer"], answer);
    }
}

/// The log's disk does not answer: `desk.log` is a pipe, and nothing reads it at first. A line that
/// waited for it would wait for good, and this test with it.
#[cfg(unix)]
#[test]
fn a_line_never_waits_for_the_log() {
    use std::io::{BufRead as _, BufReader};

    let data = Data::new("waits");
    let core = data.core();
    let pipe = data.0.join("logs/desk.log");
    fs::create_dir_all(data.0.join("logs")).unwrap();
    let made = Command::new("mkfifo").arg(&pipe).status().unwrap();
    assert!(made.success());
    let reports = Reports::new(false);
    reports.connect(&core);
    let start = Instant::now();
    let say = |n: u32| {
        let line = reports.line(Channel::Compositor, LogLevel::Info, format!("line {n}"));
        line.say_at(start + MINUTE * n);
    };
    say(0);
    assert!(
        !reports.flush(Duration::from_millis(300)),
        "nothing reads it"
    );
    (1..=1_500).for_each(say);
    assert!(!reports.flush(Duration::from_millis(1_100)));

    // A thousand wait at most. The oldest of the others are not there, and are counted.
    let lines = BufReader::new(fs::File::open(&pipe).unwrap()).lines();
    let mut log: Vec<LogEntry> = Vec::new();
    for line in lines {
        log.push(serde_json::from_str(&line.unwrap()).unwrap());
        if log.last().unwrap().message == "line 1500" {
            break;
        }
    }
    assert!(reports.flush(SOON));
    let counts = |entry: &&LogEntry| entry.channel == "boot";
    let counted: Vec<_> = log.iter().filter(counts).collect();
    assert_eq!(counted.len(), 1);
    let left_out = counted[0].fields.as_ref().unwrap()["leftOut"].as_u64();
    let heard = log.len() - 1;
    assert!((1_000..=1_001).contains(&heard), "{heard} lines");
    assert_eq!(left_out, Some(1_501 - heard as u64));
    assert_eq!(counted[0].level, LogLevel::Warn);
    // What waited for long says when it was said.
    let newest = log[log.len() - 1]
        .fields
        .as_ref()
        .expect("when it was said");
    assert!(newest["saidAt"].is_string());
}

/// stderr is the process's, so each case runs in one of its own.
#[test]
fn only_what_it_should_is_on_stderr() {
    const CHILD: &str = "DESK_TEST_REPORTS";
    if let Some(case) = std::env::var_os(CHILD) {
        return say_to_stderr(&case.to_string_lossy());
    }
    let test = "only_what_it_should_is_on_stderr";
    let stderr = |case: &str| {
        let child = Command::new(std::env::current_exe().unwrap())
            .args([test, "--exact", "--nocapture"])
            .env(CHILD, case)
            .output()
            .unwrap();
        let said = String::from_utf8_lossy(&child.stderr).into_owned();
        assert!(child.status.success(), "{case}: {said}");
        let lines = said.lines().filter(|line| line.starts_with("endue: "));
        lines.map(str::to_owned).collect::<Vec<_>>()
    };
    let (line, fatal) = ("endue: a line", "endue: the last line");
    assert_eq!(stderr("no desk"), [line, fatal]);
    assert_eq!(stderr("a desk"), [fatal], "a release build");
    assert_eq!(stderr("a desk with an echo"), [line, fatal]);
    assert_eq!(stderr("a desk that ends five times"), [fatal; 5]);
    assert_eq!(stderr("no desk after all"), [fatal, line]);
    assert_eq!(stderr("no desk after all, with an echo"), [line, fatal]);
    assert_eq!(
        stderr("a desk that ended"),
        [line, fatal],
        "its core is gone"
    );
}

fn say_to_stderr(case: &str) {
    let data = Data::new("stderr");
    let reports = Reports::new(case.ends_with("echo"));
    let starting = (case != "no desk").then(|| reports.start(&data.0));
    if case == "a desk that ended" {
        reports.connect(&data.core());
    }
    reports.line(Channel::Shell, LogLevel::Info, "a line").say();
    assert!(reports.flush(SOON));
    let times = if case.ends_with("five times") { 5 } else { 1 };
    for _ in 0..times {
        let line = reports.line(Channel::Shell, LogLevel::Error, "the last line");
        line.fatal().say();
    }
    if case.starts_with("no desk")
        && let Some(starting) = starting
    {
        starting.no_desk();
        assert!(!Path::new(&data.0).exists(), "it writes nothing");
    }
}

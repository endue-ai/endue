//! The reporter script (#864) as Claude Code runs it for its status line: it writes the limit
//! fields of the payload it is handed, and nothing else of it, to its report file through a
//! temporary file beside it, prints what the person's own command printed, runs only the programs
//! on its list and touches no other file. Unix only: it is a POSIX sh script.
#![cfg(unix)]

#[path = "fixtures/local-agents/kit.rs"]
mod kit;
#[path = "fixtures/local-agents/limits_kit.rs"]
mod limits_kit;
mod support;

use std::fs;
use std::io::Write;
use std::os::unix::fs::PermissionsExt;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};

use limits_kit::*;
use serde_json::{Value, json};
use support::home;

/// The programs the reporter may run.
const LISTED: [&str; 5] = ["cat", "awk", "mv", "rm", "sh"];
/// Programs that would connect somewhere, or run code that could: shimmed to refuse.
const REFUSED: [&str; 12] = [
    "curl",
    "wget",
    "nc",
    "ssh",
    "scp",
    "python3",
    "python",
    "node",
    "perl",
    "ruby",
    "osascript",
    "jq",
];

struct Ran {
    stdout: Vec<u8>,
    ok: bool,
}

/// Run the reporter on `payload` with `wrapped` as the person's command, in `cwd`, with `path` as
/// `PATH` when one is given.
fn run(report: &Path, wrapped: Option<&str>, payload: &str, cwd: &Path, path: Option<&str>) -> Ran {
    let mut command = Command::new("/bin/sh");
    command.arg(reporter_script()).arg(report);
    if let Some(wrapped) = wrapped {
        command.arg(wrapped);
    }
    if let Some(path) = path {
        command.env("PATH", path);
    }
    let mut child = command
        .current_dir(cwd)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .spawn()
        .unwrap();
    child
        .stdin
        .take()
        .unwrap()
        .write_all(payload.as_bytes())
        .unwrap();
    let out = child.wait_with_output().unwrap();
    Ran {
        stdout: out.stdout,
        ok: out.status.success(),
    }
}

fn report_in(dir: &Path) -> PathBuf {
    let folder = dir.join("data/agents/limits");
    fs::create_dir_all(&folder).unwrap();
    folder.join("1111111111111111.json")
}

#[test]
fn the_reporter_keeps_only_the_limit_fields_and_prints_the_wrapped_output() {
    let dir = home("reporter-script");
    let report = report_in(&dir);
    let wrapped = "printf '%s\\n' 'line one' && printf 'line two'";
    let ran = run(&report, Some(wrapped), &payload_text(), &dir, None);
    assert!(ran.ok);
    assert_eq!(ran.stdout, b"line one\nline two");
    let written: Value = serde_json::from_str(&fs::read_to_string(&report).unwrap()).unwrap();
    assert_eq!(written, json!({ "rate_limits": payload()["rate_limits"] }));
    let text = fs::read_to_string(&report).unwrap();
    for field in [
        "session_id",
        "transcript_path",
        "cwd",
        "model",
        "cost",
        "workspace",
    ] {
        assert!(!text.contains(field), "the report holds {field}: {text}");
    }

    // With no command of the person's it prints nothing.
    let ran = run(&report, None, &payload_text(), &dir, None);
    assert!(ran.ok);
    assert!(ran.stdout.is_empty());

    // A payload without limits (before the first answer, or an API key) leaves the last report.
    let mut bare = payload();
    bare.as_object_mut().unwrap().remove("rate_limits");
    let ran = run(&report, Some("printf ok"), &bare.to_string(), &dir, None);
    assert_eq!(ran.stdout, b"ok");
    let kept: Value = serde_json::from_str(&fs::read_to_string(&report).unwrap()).unwrap();
    assert_eq!(kept, written);
}

/// A folder of shims: the listed programs log their name (`@@run`) and each argument (`@@arg`, an
/// argument's later lines following it) and run the real one; the refused ones log and fail.
fn shims(dir: &Path, log: &Path) -> PathBuf {
    let bin = dir.join("shims");
    fs::create_dir_all(&bin).unwrap();
    let real = std::env::var("PATH").unwrap();
    for name in LISTED.iter().chain(REFUSED.iter()) {
        let run = if LISTED.contains(name) {
            format!("PATH='{real}' exec {name} \"$@\"")
        } else {
            "exit 127".to_owned()
        };
        let script = format!(
            "#!/bin/sh\nprintf '@@run %s\\n' '{name}' >> '{log}'\nfor a in \"$@\"; do printf '@@arg %s\\n' \"$a\" >> '{log}'; done\n{run}\n",
            log = log.display()
        );
        let path = bin.join(name);
        fs::write(&path, script).unwrap();
        fs::set_permissions(&path, fs::Permissions::from_mode(0o755)).unwrap();
    }
    bin
}

#[test]
fn the_reporter_runs_only_its_listed_programs_and_touches_one_file() {
    let dir = home("reporter-shims");
    let report = report_in(&dir);
    let log = dir.join("ran.log");
    let bin = shims(&dir, &log);
    let work = dir.join("work");
    fs::create_dir_all(&work).unwrap();

    let path = bin.display().to_string();
    let ran = run(
        &report,
        Some("printf ok"),
        &payload_text(),
        &work,
        Some(&path),
    );
    assert!(ran.ok);
    assert_eq!(ran.stdout, b"ok");
    assert!(report.is_file());

    let log = fs::read_to_string(&log).unwrap();
    assert!(!log.is_empty(), "the shims saw nothing");
    let report_text = report.display().to_string();
    let mut name = "";
    for line in log.lines() {
        if let Some(ran) = line.strip_prefix("@@run ") {
            name = ran;
            assert!(LISTED.contains(&name), "the reporter ran {name}");
        } else if let Some(arg) = line.strip_prefix("@@arg ") {
            // Every path it hands a program is its report file or that file's temporary beside it.
            if arg.starts_with('/') {
                assert!(arg.starts_with(&report_text), "{name} was handed {arg}");
            }
        }
    }
    assert!(
        fs::read_dir(&work).unwrap().next().is_none(),
        "the working folder changed"
    );
    assert_eq!(
        fs::read_dir(report.parent().unwrap()).unwrap().count(),
        1,
        "only the report is left"
    );

    // The script itself names no program that connects, and no file but its report.
    let source = fs::read_to_string(reporter_script()).unwrap();
    for program in REFUSED {
        let named = source
            .split(|c: char| !c.is_ascii_alphanumeric())
            .any(|word| word == program);
        assert!(!named, "the reporter names {program}");
    }
    assert!(!source.contains("/dev/tcp"), "the reporter opens a socket");
}

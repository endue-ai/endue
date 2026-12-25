//! A program nobody is signed in to (ADR 0902), against a fake `codex` and `claude` that run but
//! answer only once a file says the person signed in: the turn fails with the reason, the brain then
//! says it cannot answer without starting the program again, and the first answer after a sign-in
//! makes it one that can.
#![cfg(unix)]

mod support;

use std::fs;
use std::os::unix::fs::PermissionsExt;
use std::path::{Path, PathBuf};

use desk_brain::{Brain, Unavailable};
use desk_brain_local::{ClaudeCodeOptions, CodexOptions, LocalBrain};
use support::{Folder, open, text, turn};

/// `codex exec`, whose answer goes to the file after `--output-last-message`.
const CODEX: &str = r#"#!/bin/sh
dir="$(dirname "$0")"
echo "$1" >> "$dir/runs"
if [ "$1" = "--version" ]; then echo "codex-cli 0.180.0"; exit 0; fi
if [ ! -f "$dir/signed-in" ]; then
    echo "Error: Not logged in. Run \`codex login\` or set CODEX_API_KEY." >&2
    exit 1
fi
cat > /dev/null
while [ "$1" != "--output-last-message" ]; do shift; done
echo "Hello." > "$2"
"#;

/// `claude -p`, one run an answer or one process that answers each line it reads.
const CLAUDE: &str = r#"#!/bin/sh
dir="$(dirname "$0")"
echo "$1" >> "$dir/runs"
if [ "$1" = "--version" ]; then echo "9.9.9 (Claude Code)"; exit 0; fi
if [ -f "$dir/signed-in" ]; then
    reply='{"type":"result","is_error":false,"result":"Hello."}'
else
    reply='{"type":"result","is_error":true,"api_error_status":null,"api_error":"no_credential","result":"Not logged in · Please run /login"}'
fi
case " $* " in
    *" --input-format "*) while read -r _; do echo "$reply"; done ;;
    *) cat > /dev/null; echo "$reply" ;;
esac
"#;

fn fake(folder: &Path, name: &str, script: &str) -> PathBuf {
    let bin = folder.join("bin");
    fs::create_dir_all(&bin).unwrap();
    let program = bin.join(name);
    fs::write(&program, script).unwrap();
    fs::set_permissions(&program, fs::Permissions::from_mode(0o755)).unwrap();
    program
}

fn signed_out_then_in(brain: &LocalBrain, program: &Path, why: Unavailable) {
    let runs = || {
        fs::read_to_string(program.with_file_name("runs"))
            .unwrap_or_default()
            .lines()
            .count()
    };
    // It runs, so it looks like a brain that can answer until it is asked.
    brain.list_spaces().expect("the program runs");
    let (session, lease) = open(brain, "desk-a");
    let (result, events) = turn(brain, &session, &lease, "hi");
    assert_eq!(result, Err(why.failure()));
    assert!(events.is_empty(), "{events:?}");

    let ran = runs();
    assert_eq!(brain.list_spaces().err(), Some(why.failure()));
    assert_eq!(runs(), ran, "nothing is started to say so again");

    // Chosen by the person it is asked all the same, so signing in works from the next line on.
    fs::write(program.with_file_name("signed-in"), "").unwrap();
    let (result, events) = turn(brain, &session, &lease, "hi");
    result.unwrap();
    assert_eq!(text(&events), "Hello.");
    brain.list_spaces().expect("it answered, so it can");
}

#[test]
fn a_codex_nobody_is_signed_in_to_cannot_answer_until_someone_is() {
    let folder = Folder::new();
    let program = fake(folder.path(), "codex", CODEX);
    let brain = LocalBrain::codex(folder.path().join("brain"), CodexOptions::new(&program));
    signed_out_then_in(&brain.unwrap(), &program, Unavailable::CodexSignedOut);
}

#[test]
fn a_claude_code_nobody_is_signed_in_to_cannot_answer_until_someone_is() {
    for stream in [false, true] {
        let folder = Folder::new();
        let program = fake(folder.path(), "claude", CLAUDE);
        let options = ClaudeCodeOptions::new(&program).with_stream(stream);
        let brain = LocalBrain::claude_code(folder.path().join("brain"), options);
        signed_out_then_in(&brain.unwrap(), &program, Unavailable::ClaudeSignedOut);
    }
}

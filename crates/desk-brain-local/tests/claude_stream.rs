//! Claude Code kept running for a conversation (ED-13, ADR 0486), against a fake `claude` that
//! reads stream-json messages on stdin and answers each with the next scripted `result` line. It
//! logs every start, so a test counts how many processes a turn took.
#![cfg(unix)]

mod support;

use std::fs;
use std::os::unix::fs::PermissionsExt;
use std::path::{Path, PathBuf};
use std::thread;
use std::time::{Duration, Instant};

use desk_brain::{
    Brain, ContentPart, ImageMediaType, ImagePart, ToolDefinition, TurnRequest, UserMessage,
};
use desk_brain_local::{ClaudeCodeOptions, LocalBrain};
use serde_json::{Value, json};
use support::{Folder, kinds, open, submit, text};

/// Each message is `in-<n>`; `crash-<n>` makes it exit instead of answering message n, once.
const FAKE: &str = r#"#!/bin/sh
dir="$(dirname "$0")"
if [ "$1" = "--version" ]; then echo "9.9.9 (Claude Code)"; exit 0; fi
echo $$ >> "$dir/starts"
printf '%s\n' "$@" > "$dir/args"
case " $* " in
  *" --input-format "*) ;;
  *) cat > "$dir/stdin"; cat "$dir/reply-0.json"; exit 0 ;;
esac
while IFS= read -r line; do
  n=$(cat "$dir/count" 2>/dev/null || echo 0)
  printf '%s\n' "$line" > "$dir/in-$n"
  if [ -f "$dir/crash-$n" ]; then rm "$dir/crash-$n"; exit 3; fi
  echo $((n + 1)) > "$dir/count"
  printf '%s\n' '{"type":"system","subtype":"init"}'
  cat "$dir/reply-$n.json"
  echo
done
echo $$ >> "$dir/ends"
"#;

/// A fake `claude` in `folder/bin`, answering its messages with `replies` in order.
fn fake(folder: &Path, replies: &[Value]) -> PathBuf {
    let bin = folder.join("bin");
    fs::create_dir_all(&bin).unwrap();
    for (n, reply) in replies.iter().enumerate() {
        fs::write(bin.join(format!("reply-{n}.json")), reply.to_string()).unwrap();
    }
    let program = bin.join("claude");
    fs::write(&program, FAKE).unwrap();
    fs::set_permissions(&program, fs::Permissions::from_mode(0o755)).unwrap();
    program
}

fn read(program: &Path, file: &str) -> String {
    fs::read_to_string(program.with_file_name(file)).unwrap_or_default()
}

/// How many processes have started.
fn starts(program: &Path) -> usize {
    read(program, "starts").lines().count()
}

/// The text of message `n` as the program read it.
fn message(program: &Path, n: usize) -> String {
    let line: Value = serde_json::from_str(&read(program, &format!("in-{n}"))).unwrap();
    assert_eq!(line["type"], "user");
    line["message"]["content"].as_str().unwrap().to_owned()
}

fn call(n: usize) -> Value {
    json!({ "type": "result", "is_error": false, "result": "",
        "structured_output": { "say": "", "calls": [
            { "tool": "endue_git_state", "arguments": { "step": n } } ] } })
}

fn words(text: &str) -> Value {
    json!({ "type": "result", "is_error": false, "result": "",
        "structured_output": { "say": text, "calls": [] } })
}

fn tool(name: &str) -> ToolDefinition {
    ToolDefinition {
        name: name.to_owned(),
        description: "The branch and the changed files. It only reads.".to_owned(),
        schema: json!({ "type": "object", "properties": {} })
            .as_object()
            .cloned()
            .unwrap(),
    }
}

fn request(lease: &str, parts: Vec<ContentPart>, tool_name: &str) -> TurnRequest {
    TurnRequest {
        lease_id: lease.to_owned(),
        message: UserMessage {
            role: Default::default(),
            content: parts,
        },
        tools: Some(vec![tool(tool_name)]),
        tool_choice: None,
        context: None,
        parallel_tool_calls: None,
    }
}

fn brain(folder: &Folder, program: &Path, idle: Duration) -> LocalBrain {
    let options = ClaudeCodeOptions::new(program).with_idle(idle);
    LocalBrain::claude_code(folder.path().join("brain"), options).unwrap()
}

/// Say `line` with `tool_name` offered, then answer each call until she speaks: her words.
fn errand(
    brain: &LocalBrain,
    (session, lease): (&str, &str),
    line: &str,
    tool_name: &str,
) -> String {
    let mut events = Vec::new();
    let said = request(lease, vec![ContentPart::text(line)], tool_name);
    brain
        .create_turn(session, &said, &mut |e| {
            events.push(serde_json::to_value(e).unwrap());
        })
        .unwrap();
    let turn = events[0]["turnId"].as_str().unwrap().to_owned();
    loop {
        let Some(asked) = events.iter().find(|e| e["type"] == "tool.call") else {
            return text(&events);
        };
        let call_id = asked["call"]["callId"].as_str().unwrap().to_owned();
        let output = json!({ "branch": "main", "for": asked["call"]["arguments"] });
        let (result, next) = submit(brain, session, &turn, lease, &call_id, output);
        result.unwrap();
        events = next;
    }
}

#[test]
fn one_process_serves_a_turn_of_many_steps() {
    let folder = Folder::new();
    let program = fake(folder.path(), &[call(1), call(2), call(3), words("Done.")]);
    let brain = brain(&folder, &program, Duration::from_secs(60));
    let (session, lease) = open(&brain, "desk-a");
    let said = errand(
        &brain,
        (&session, &lease),
        "check the repo",
        "endue_git_state",
    );
    assert_eq!(said, "Done.");
    assert_eq!(starts(&program), 1, "one process for four answers");
    let first = message(&program, 0);
    assert!(
        first.starts_with("The conversation so far") && first.contains("Person: check the repo")
    );
    for n in 1..4 {
        let next = message(&program, n);
        assert!(next.starts_with("More of the conversation"), "{next}");
        assert!(
            !next.contains("Person: check the repo"),
            "only what is new: {next}"
        );
        assert!(next.contains("Tool endue_git_state answered:"), "{next}");
    }
}

#[test]
fn the_program_runs_with_no_tools_and_no_sessions_of_its_own() {
    let folder = Folder::new();
    let program = fake(folder.path(), &[words("Hi.")]);
    let brain = brain(&folder, &program, Duration::from_secs(60));
    let (session, lease) = open(&brain, "desk-a");
    errand(&brain, (&session, &lease), "hello", "endue_git_state");
    let args: Vec<String> = read(&program, "args").lines().map(str::to_owned).collect();
    let has = |pair: [&str; 2]| args.windows(2).any(|w| w[0] == pair[0] && w[1] == pair[1]);
    assert!(has(["--input-format", "stream-json"]) && has(["--output-format", "stream-json"]));
    assert!(
        has(["--tools", ""]) && has(["--permission-mode", "dontAsk"]),
        "{args:?}"
    );
    for flag in [
        "-p",
        "--strict-mcp-config",
        "--safe-mode",
        "--no-session-persistence",
    ] {
        assert!(args.iter().any(|a| a == flag), "{flag}: {args:?}");
    }
    assert!(!args.iter().any(|a| a == "--allowedTools"));
}

#[test]
fn a_crash_mid_turn_starts_it_again_from_the_results_it_has() {
    let folder = Folder::new();
    let program = fake(folder.path(), &[call(1), call(2), words("Done.")]);
    fs::write(program.with_file_name("crash-2"), "").unwrap();
    let brain = brain(&folder, &program, Duration::from_secs(60));
    let (session, lease) = open(&brain, "desk-a");
    let said = errand(
        &brain,
        (&session, &lease),
        "check the repo",
        "endue_git_state",
    );
    assert_eq!(said, "Done.");
    assert_eq!(starts(&program), 2, "started again once");
    let again = message(&program, 2);
    assert!(again.starts_with("The conversation so far"), "{again}");
    assert!(again.contains("Person: check the repo"));
    assert_eq!(
        again.matches("Tool endue_git_state answered:").count(),
        2,
        "{again}"
    );
}

fn wait_for(what: impl Fn() -> bool) -> bool {
    let until = Instant::now() + Duration::from_secs(5);
    while Instant::now() < until {
        if what() {
            return true;
        }
        thread::sleep(Duration::from_millis(20));
    }
    false
}

#[test]
fn an_idle_process_ends() {
    let folder = Folder::new();
    let program = fake(folder.path(), &[words("Hi.")]);
    let brain = brain(&folder, &program, Duration::from_millis(200));
    let (session, lease) = open(&brain, "desk-a");
    errand(&brain, (&session, &lease), "hello", "endue_git_state");
    assert!(
        wait_for(|| read(&program, "ends").lines().count() == 1),
        "ended when idle"
    );

    let other = Folder::new();
    let program = fake(other.path(), &[words("Hi.")]);
    let kept = self::brain(&other, &program, Duration::from_secs(60));
    let (session, lease) = open(&kept, "desk-a");
    errand(&kept, (&session, &lease), "hello", "endue_git_state");
    assert_eq!(read(&program, "ends"), "");
    drop(kept);
    assert!(
        wait_for(|| read(&program, "ends").lines().count() == 1),
        "ended with the desk"
    );
}

#[test]
fn another_conversation_or_other_tools_start_a_fresh_process() {
    let folder = Folder::new();
    let program = fake(
        folder.path(),
        &[words("One."), words("Two."), words("Three.")],
    );
    let brain = brain(&folder, &program, Duration::from_secs(60));
    let (first, lease) = open(&brain, "desk-a");
    errand(&brain, (&first, &lease), "hello", "endue_git_state");
    let (second, other_lease) = open(&brain, "desk-b");
    errand(
        &brain,
        (&second, &other_lease),
        "hello there",
        "endue_git_state",
    );
    assert_eq!(starts(&program), 2, "a session it has not read");
    errand(&brain, (&first, &lease), "and now?", "endue_notes_list");
    assert_eq!(starts(&program), 3, "other tools");
}

#[test]
fn a_picture_goes_the_old_way() {
    const PNG: &str = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";
    let folder = Folder::new();
    // One run per answer: the fake reads stdin to its end, prints the result and exits.
    let program = fake(folder.path(), &[words("A pixel.")]);
    let brain = brain(&folder, &program, Duration::from_secs(60));
    let (session, lease) = open(&brain, "desk-a");
    let picture = ImagePart::new(ImageMediaType::ImagePng, PNG);
    let parts = vec![
        ContentPart::text("what is this?"),
        ContentPart::Image(picture),
    ];
    let mut events = Vec::new();
    brain
        .create_turn(
            &session,
            &request(&lease, parts, "endue_git_state"),
            &mut |e| {
                events.push(serde_json::to_value(e).unwrap());
            },
        )
        .unwrap();
    assert_eq!(
        kinds(&events),
        ["turn.started", "text.delta", "turn.completed"]
    );
    let args = read(&program, "args");
    assert!(
        args.contains("--allowedTools\nRead\n") && !args.contains("stream-json"),
        "{args}"
    );
}

//! Claude Code as the brain's model (ADR 0109), against a fake `claude`: a shell script that keeps
//! each run's arguments and stdin and prints the next scripted answer. A turn's tools go in the
//! system prompt and the schema, the conversation goes on stdin, a structured answer's calls go out
//! one at a time, and their results come back to Claude Code in the next run's transcript.
#![cfg(unix)]

mod support;

use std::fs;
use std::os::unix::fs::PermissionsExt;
use std::path::{Path, PathBuf};

use desk_brain::{
    Brain, ContentPart, ImageMediaType, ImagePart, ToolDefinition, TurnRequest, UserMessage,
};
use desk_brain_local::{ClaudeCodeOptions, CodexOptions, LocalBrain};
use serde_json::{Value, json};
use support::{Contract, Folder, kinds, open, submit, text};

const FAKE: &str = r#"#!/bin/sh
dir="$(dirname "$0")"
if [ "$1" = "--version" ]; then echo "9.9.9 (Claude Code)"; exit 0; fi
n=$(ls "$dir" | grep -c '^stdin-')
printf '%s\n' "$@" > "$dir/args-$n"
ls > "$dir/files-$n"
cat > "$dir/stdin-$n"
cat "$dir/reply-$n.json"
"#;

/// A fake `claude` in `folder/bin`, answering its runs with `replies` in order.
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
    fs::read_to_string(program.with_file_name(file)).unwrap()
}

fn turn_request(lease: &str, parts: &[&str]) -> TurnRequest {
    let part = |text: &&str| ContentPart::text(*text);
    let tool = ToolDefinition {
        name: "endue_git_state".to_owned(),
        description: "The branch and the changed files. It only reads.".to_owned(),
        schema: json!({ "type": "object", "properties": {} })
            .as_object()
            .cloned()
            .unwrap(),
    };
    TurnRequest {
        lease_id: lease.to_owned(),
        message: UserMessage {
            role: Default::default(),
            content: parts.iter().map(part).collect(),
        },
        tools: Some(vec![tool]),
        tool_choice: None,
        context: None,
        parallel_tool_calls: None,
    }
}

#[test]
fn a_structured_call_goes_to_the_desk_and_its_result_back_to_claude_code() {
    let folder = Folder::new();
    let program = fake(
        folder.path(),
        &[
            json!({ "type": "result", "is_error": false, "result": "",
                "structured_output": { "say": "", "calls": [
                    { "tool": "endue_git_state", "arguments": { "path": "." } } ] } }),
            json!({ "type": "result", "is_error": false, "result": "",
                "structured_output": { "say": "You are on main; nothing changed.", "calls": [] } }),
        ],
    );
    let options = ClaudeCodeOptions::new(&program)
        .with_model("haiku")
        .with_stream(false);
    let brain = LocalBrain::claude_code(folder.path().join("brain"), options).unwrap();
    assert_eq!(brain.model(), "haiku");
    assert_eq!(brain.base_url(), program.display().to_string());
    brain.list_spaces().expect("claude --version answers");
    let (session, lease) = open(&brain, "desk-a");

    let desk =
        "[The desk as the person sees it]\n- w1: Git (endue.git) (focused)\n[The person says:]\n";
    let contract = Contract::new();
    let mut events = Vec::new();
    let request = turn_request(&lease, &[desk, "what changed?"]);
    brain
        .create_turn(&session, &request, &mut |event| {
            let event = serde_json::to_value(event).unwrap();
            contract.check("TurnEvent", &event);
            events.push(event);
        })
        .unwrap();
    assert_eq!(
        kinds(&events),
        ["turn.started", "tool.call", "turn.completed"]
    );
    let call = &events[1]["call"];
    assert_eq!(call["name"], "endue_git_state");
    assert_eq!(call["arguments"], json!({ "path": "." }));
    assert_eq!(events[2]["stopReason"], "tool_call");

    let args = read(&program, "args-0");
    assert!(
        args.starts_with("-p\n--output-format\njson\n--tools\n\n"),
        "{args}"
    );
    assert!(args.contains("\n- endue_git_state: The branch and the changed files."));
    assert!(args.contains("\n--json-schema\n{"));
    assert!(args.ends_with("\n--model\nhaiku\n"));
    let stdin = read(&program, "stdin-0");
    assert!(
        stdin.contains(&format!("Person: {desk}what changed?")),
        "{stdin}"
    );

    let turn_id = events[0]["turnId"].as_str().unwrap().to_owned();
    let call_id = call["callId"].as_str().unwrap().to_owned();
    let output = json!({ "branch": "main", "changed": [] });
    let (result, events) = submit(&brain, &session, &turn_id, &lease, &call_id, output);
    result.unwrap();
    assert_eq!(kinds(&events), ["text.delta", "turn.completed"]);
    assert_eq!(text(&events), "You are on main; nothing changed.");
    let stdin = read(&program, "stdin-1");
    assert!(stdin.contains("\n\nEris called endue_git_state with {\"path\":\".\"}\n\n"));
    let answered = "Tool endue_git_state answered:\n| {\"branch\":\"main\",\"changed\":[]}";
    let other_order = "Tool endue_git_state answered:\n| {\"changed\":[],\"branch\":\"main\"}";
    assert!(
        stdin.contains(answered) || stdin.contains(other_order),
        "{stdin}"
    );
}

const PNG: &str = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";

#[test]
fn an_image_goes_to_the_agent_program_as_a_file_it_reads() {
    let folder = Folder::new();
    let said = json!({ "type": "result", "is_error": false, "result": "",
        "structured_output": { "say": "A red dot.", "calls": [] } });
    let program = fake(folder.path(), &[said]);
    let brain_folder = folder.path().join("brain");
    let options = ClaudeCodeOptions::new(&program).with_stream(false);
    let brain = LocalBrain::claude_code(&brain_folder, options).unwrap();
    let (session, lease) = open(&brain, "desk-a");
    let shown = brain.get_session(&session).unwrap();
    assert_eq!(shown.capabilities.and_then(|c| c.images), Some(true));

    let mut request = turn_request(&lease, &["what does the picture show?"]);
    let picture = ImagePart::new(ImageMediaType::ImagePng, PNG);
    request.message.content.push(ContentPart::Image(picture));
    brain.create_turn(&session, &request, &mut |_| {}).unwrap();

    // While it ran, the picture was a file in its folder, and the prompt named it.
    let files = read(&program, "files-0");
    let name = files
        .lines()
        .find(|f| f.starts_with("picture-") && f.ends_with("-1.png"))
        .expect("the picture's file")
        .to_owned();
    let stdin = read(&program, "stdin-0");
    assert!(stdin.contains(&format!("{name} in your folder")), "{stdin}");
    assert!(
        !stdin.contains(PNG),
        "the bytes go as a file, never in the prompt"
    );
    // It may read that file, and nothing else of its own.
    let args = read(&program, "args-0");
    assert!(
        args.starts_with("-p\n--output-format\njson\n--tools\nRead\n"),
        "{args}"
    );
    assert!(args.contains("\n--allowedTools\nRead\n"), "{args}");
    // The turn is over: the file is gone, and the state keeps no bytes.
    assert!(!brain_folder.join(&name).exists());
    for entry in fs::read_dir(&brain_folder).unwrap() {
        let kept = fs::read_to_string(entry.unwrap().path()).unwrap_or_default();
        assert!(!kept.contains(PNG));
    }
}

/// A fake `codex`: keeps the schema it was given as `asked-schema.json`, and says hello in the
/// file it is told to answer in.
const FAKE_CODEX: &str = r#"#!/bin/sh
answer=""
schema=""
while [ $# -gt 0 ]; do
  case "$1" in
    --output-last-message) answer="$2"; shift ;;
    --output-schema) schema="$2"; shift ;;
  esac
  shift
done
cat > /dev/null
if [ -n "$schema" ]; then cp "$schema" asked-schema.json; fi
echo '{ "say": "Hello.", "calls": [] }' > "$answer"
"#;

/// Whether Claude Code and Codex were told that their answer to the turn must call a tool.
fn must_call(choice: Option<Value>) -> [bool; 2] {
    let folder = Folder::new();
    let said = json!({ "type": "result", "is_error": false, "result": "",
        "structured_output": { "say": "Hello.", "calls": [] } });
    let program = fake(folder.path(), &[said]);
    let options = ClaudeCodeOptions::new(&program).with_stream(false);
    let claude = LocalBrain::claude_code(folder.path().join("claude"), options).unwrap();
    let codex_program = program.with_file_name("codex");
    fs::write(&codex_program, FAKE_CODEX).unwrap();
    fs::set_permissions(&codex_program, fs::Permissions::from_mode(0o755)).unwrap();
    let codex_folder = folder.path().join("codex");
    let codex = LocalBrain::codex(&codex_folder, CodexOptions::new(codex_program)).unwrap();
    for brain in [&claude, &codex] {
        let (session, lease) = open(brain, "desk-a");
        let mut request = turn_request(&lease, &["hello"]);
        request.tool_choice = choice.clone().map(|c| serde_json::from_value(c).unwrap());
        let fact = json!({ "facts": [{ "id": "f1", "text": "Likes short answers." }] });
        request.context = Some(serde_json::from_value(fact).unwrap());
        brain.create_turn(&session, &request, &mut |_| {}).unwrap();
    }
    let schema = fs::read_to_string(codex_folder.join("asked-schema.json")).unwrap();
    [read(&program, "args-0"), schema].map(|asked| asked.contains("\"minItems\":1"))
}

#[test]
fn only_a_turn_that_must_call_a_tool_is_made_to() {
    assert_eq!(must_call(None), [false, false], "an ordinary turn");
    assert_eq!(must_call(Some(json!({ "type": "auto" }))), [false, false]);
    assert_eq!(must_call(Some(json!({ "type": "required" }))), [true, true]);
    let named = json!({ "type": "tool", "name": "endue_git_state" });
    assert_eq!(must_call(Some(named)), [true, true]);
}

#[test]
fn a_claude_code_that_is_not_installed_is_unreachable() {
    let folder = Folder::new();
    let missing = folder.path().join("nowhere/claude");
    let brain = LocalBrain::claude_code(folder.path(), ClaudeCodeOptions::new(missing)).unwrap();
    assert_eq!(brain.model(), "claude");
    assert!(matches!(
        brain.list_spaces(),
        Err(desk_brain::BrainFailure::Unreachable(_))
    ));
    let (session, lease) = open(&brain, "desk-a");
    let failed = brain.create_turn(&session, &turn_request(&lease, &["hi"]), &mut |_| {});
    assert!(matches!(
        failed,
        Err(desk_brain::BrainFailure::Unreachable(_))
    ));
}

/// The person's real Claude Code, signed in: one turn that must call the offered tool, then words.
/// People run it: `cargo test -p desk-brain-local --test claude_code -- --ignored`.
#[test]
#[ignore = "runs the installed Claude Code, which needs its sign-in and the network"]
fn the_installed_claude_code_calls_the_tool_the_desk_points_at_then_answers() {
    let home = std::env::var_os("HOME").map(PathBuf::from);
    let program = desk_brain_local::find_claude(std::env::var_os("PATH"), home)
        .expect("Claude Code is installed");
    let folder = Folder::new();
    let options = ClaudeCodeOptions::new(program)
        .with_model("haiku")
        .with_stream(false);
    let brain = LocalBrain::claude_code(folder.path(), options).unwrap();
    let (session, lease) = open(&brain, "desk-a");
    let desk = "[The desk as the person sees it while saying the line below.]\n\
        Screen 1440×900, 1 window(s), front to back:\n\
        - w1: Git (endue.git) (focused), right, at 760,40 size 640×800\n  \
        endue.git tools: endue_git_state\n[The person says:]\n";
    let mut events = Vec::new();
    let request = turn_request(&lease, &[desk, "What changed in this repository?"]);
    let mut keep = |e| events.push(serde_json::to_value(e).unwrap());
    brain.create_turn(&session, &request, &mut keep).unwrap();
    let kinds_seen = kinds(&events);
    assert_eq!(
        kinds_seen,
        ["turn.started", "tool.call", "turn.completed"],
        "{events:?}"
    );
    assert_eq!(events[1]["call"]["name"], "endue_git_state");
    let turn_id = events[0]["turnId"].as_str().unwrap().to_owned();
    let call_id = events[1]["call"]["callId"].as_str().unwrap().to_owned();
    let output = json!({ "branch": "main", "changed": ["README.md"] });
    let (result, events) = submit(&brain, &session, &turn_id, &lease, &call_id, output);
    result.unwrap();
    assert_eq!(
        kinds(&events),
        ["text.delta", "turn.completed"],
        "{events:?}"
    );
    let said = text(&events);
    println!("Claude Code said: {said}");
    assert!(said.contains("README"), "{said}");
}

//! A fake `claude` that reads stream-json messages on stdin and answers each with the next scripted
//! `result` line, and a brain on it. It is not a test file itself.
#![allow(dead_code)]

use std::fs;
use std::os::unix::fs::PermissionsExt;
use std::path::{Path, PathBuf};
use std::time::Duration;

use desk_brain::{ContentPart, ToolDefinition, TurnRequest, UserMessage};
use desk_brain_local::{ClaudeCodeOptions, LocalBrain};
use serde_json::{Value, json};

use super::support::Folder;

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
pub fn fake(folder: &Path, replies: &[Value]) -> PathBuf {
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

pub fn read(program: &Path, file: &str) -> String {
    fs::read_to_string(program.with_file_name(file)).unwrap_or_default()
}

/// How many processes have started.
pub fn starts(program: &Path) -> usize {
    read(program, "starts").lines().count()
}

/// The text of message `n` as the program read it.
pub fn message(program: &Path, n: usize) -> String {
    let line: Value = serde_json::from_str(&read(program, &format!("in-{n}"))).unwrap();
    assert_eq!(line["type"], "user");
    line["message"]["content"].as_str().unwrap().to_owned()
}

pub fn call(n: usize) -> Value {
    json!({ "type": "result", "is_error": false, "result": "",
        "structured_output": { "say": "", "calls": [
            { "tool": "endue_git_state", "arguments": { "step": n } } ] } })
}

pub fn words(text: &str) -> Value {
    json!({ "type": "result", "is_error": false, "result": "",
        "structured_output": { "say": text, "calls": [] } })
}

pub fn tool(name: &str) -> ToolDefinition {
    ToolDefinition {
        name: name.to_owned(),
        description: "The branch and the changed files. It only reads.".to_owned(),
        schema: json!({ "type": "object", "properties": {} })
            .as_object()
            .cloned()
            .unwrap(),
    }
}

pub fn request(lease: &str, parts: Vec<ContentPart>, tool_name: &str) -> TurnRequest {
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

pub fn brain(folder: &Folder, program: &Path, idle: Duration) -> LocalBrain {
    let options = ClaudeCodeOptions::new(program).with_idle(idle);
    LocalBrain::claude_code(folder.path().join("brain"), options).unwrap()
}

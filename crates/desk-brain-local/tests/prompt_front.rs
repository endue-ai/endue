//! The rule for "this" (ADR 0615): when the desk's lines name the app in front, the system prompt
//! Claude Code and Codex get reads "this", "here" and "이거" as what is in front, its selected text
//! first, and asks for a screenshot only when those lines give no text. Checked against a fake
//! `claude` that keeps its arguments, where the system prompt goes.
#![cfg(unix)]

mod support;

use std::fs;
use std::os::unix::fs::PermissionsExt;

use desk_brain::{Brain, ContentPart, ToolDefinition, TurnRequest, UserMessage};
use desk_brain_local::{ClaudeCodeOptions, LocalBrain};
use serde_json::json;
use support::{Folder, open};

const FAKE: &str = r#"#!/bin/sh
dir="$(dirname "$0")"
if [ "$1" = "--version" ]; then echo "9.9.9 (Claude Code)"; exit 0; fi
printf '%s\n' "$@" > "$dir/args"
cat > /dev/null
echo '{"type":"result","is_error":false,"result":"","structured_output":{"say":"Done.","calls":[]}}'
"#;

#[test]
fn this_means_what_is_in_front() {
    let folder = Folder::new();
    let bin = folder.path().join("bin");
    fs::create_dir_all(&bin).unwrap();
    let program = bin.join("claude");
    fs::write(&program, FAKE).unwrap();
    fs::set_permissions(&program, fs::Permissions::from_mode(0o755)).unwrap();
    let options = ClaudeCodeOptions::new(&program).with_stream(false);
    let brain = LocalBrain::claude_code(folder.path().join("brain"), options).unwrap();
    let (session, lease) = open(&brain, "desk-front");

    let desk = "[The desk as the person sees it while saying the line below, and the app in front \
                of it.]\n[In front: Safari (com.apple.Safari).]\nWindow: \"Release notes\"\n\
                Selected text:\n| hello world\n[The person says:]\n";
    let tool = ToolDefinition {
        name: "desk-screenshot".to_owned(),
        description: "A picture of the screen.".to_owned(),
        schema: json!({ "type": "object" }).as_object().cloned().unwrap(),
    };
    let request = TurnRequest {
        lease_id: lease,
        message: UserMessage {
            role: Default::default(),
            content: vec![ContentPart::text(desk), ContentPart::text("이거 요약해")],
        },
        tools: Some(vec![tool]),
        tool_choice: None,
        context: None,
    };
    brain.create_turn(&session, &request, &mut |_| {}).unwrap();

    let args = fs::read_to_string(bin.join("args")).unwrap();
    let prompt = args.split_whitespace().collect::<Vec<_>>().join(" ");
    let rule = "When the desk's lines name the app in front, \"this\", \"here\" or \"이거\" mean \
                what is in front: its selected text first, then its page or window.";
    assert!(prompt.contains(rule), "{prompt}");
    assert!(
        prompt.contains("Take a screenshot only when these lines give no text to work on."),
        "{prompt}"
    );
    assert!(
        prompt
            .contains("the selected text in the desk's lines, every line of it marked with \"|\""),
        "selected text is data: {prompt}"
    );
}

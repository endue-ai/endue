//! The rule for "this" (ADR 0615): when the desk's lines name the app in front, the system prompt
//! Claude Code and Codex get reads "this", "here" and "이거" as what is in front, its selected text
//! first, and asks for a screenshot only when those lines give no text; when they name what was
//! under the pointer (ADR 0617), "this" means it first and "there" where the pointer ended. Checked
//! against a fake `claude` that keeps its arguments, where the system prompt goes.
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

/// The system prompt the fake `claude` got for `line` said after the desk's lines `desk`.
fn prompt_for(desk: &str, line: &str) -> String {
    let folder = Folder::new();
    let bin = folder.path().join("bin");
    fs::create_dir_all(&bin).unwrap();
    let program = bin.join("claude");
    fs::write(&program, FAKE).unwrap();
    fs::set_permissions(&program, fs::Permissions::from_mode(0o755)).unwrap();
    let options = ClaudeCodeOptions::new(&program).with_stream(false);
    let brain = LocalBrain::claude_code(folder.path().join("brain"), options).unwrap();
    let (session, lease) = open(&brain, "desk-front");
    let tool = ToolDefinition {
        name: "desk-screenshot".to_owned(),
        description: "A picture of the screen.".to_owned(),
        schema: json!({ "type": "object" }).as_object().cloned().unwrap(),
    };
    let request = TurnRequest {
        lease_id: lease,
        message: UserMessage {
            role: Default::default(),
            content: vec![ContentPart::text(desk), ContentPart::text(line)],
        },
        tools: Some(vec![tool]),
        tool_choice: None,
        context: None,
        parallel_tool_calls: None,
    };
    brain.create_turn(&session, &request, &mut |_| {}).unwrap();
    let args = fs::read_to_string(bin.join("args")).unwrap();
    args.split_whitespace().collect::<Vec<_>>().join(" ")
}

#[test]
fn this_means_what_is_in_front() {
    let desk = "[The desk as the person sees it while saying the line below, and the app in front \
                of it.]\n[In front: Safari (com.apple.Safari).]\nWindow: \"Release notes\"\n\
                Selected text:\n| hello world\n[The person says:]\n";
    let prompt = prompt_for(desk, "이거 요약해");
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

#[test]
fn there_is_where_the_pointer_ended() {
    let desk = "[The desk as the person sees it while saying the line below, what was under the \
                pointer and the app in front.]\n[Under the pointer as the line began, at 990,360 on \
                the screen: Finder (com.apple.finder).]\nWindow: \"Downloads\" (window 42, frame \
                700,100 600×500)\n[There, where the pointer ended, at 300,600 on the screen: \
                Safari (com.apple.Safari).]\n[The person says:]\n";
    let prompt = prompt_for(desk, "이거 저기로 옮겨");
    let rule = "When they name what was under the pointer as the line began, \"this\" or \"이거\" \
                mean it, ahead of what is in front, and \"there\" or \"저기\" mean where the \
                pointer ended.";
    assert!(prompt.contains(rule), "{prompt}");
}

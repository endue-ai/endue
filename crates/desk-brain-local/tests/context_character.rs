//! Eris's character (ADR 0616): the desk sends it as facts of the turn's context
//! (`desk.eris.persona`, `desk.eris.address`, `desk.eris.talk`), and the model reads them under a
//! heading of their own, before what the desk knows about the person. The system prompt asks for
//! no length of its own: it defers to that setup.

mod support;

use desk_brain::{
    Brain, ContentPart, ContextFact, ToolDefinition, TurnContext, TurnRequest, UserMessage,
};
use serde_json::{Value, json};
use support::{FakeOllama, Folder, Reply, brain, done, open, say};

fn fact(id: &str, text: &str) -> ContextFact {
    ContextFact {
        id: id.to_owned(),
        text: text.to_owned(),
    }
}

fn request(lease: &str, tools: Option<Vec<ToolDefinition>>) -> TurnRequest {
    TurnRequest {
        lease_id: lease.to_owned(),
        message: UserMessage {
            role: Default::default(),
            content: vec![ContentPart::text("안녕")],
        },
        tools,
        tool_choice: None,
        context: Some(TurnContext {
            facts: Some(vec![
                fact("f1", "The person's office is on the third floor."),
                fact(
                    "desk.eris.persona",
                    "You are Eris: calm, with a little dry wit.",
                ),
                fact("desk.eris.address", "Call the person \"보스\"."),
                fact(
                    "desk.eris.talk",
                    "Keep answers to one or two short sentences.",
                ),
            ]),
            episodes: None,
            working: None,
        }),
        parallel_tool_calls: None,
    }
}

fn system_texts(body: &Value) -> Vec<String> {
    body["messages"]
        .as_array()
        .unwrap()
        .iter()
        .filter(|m| m["role"] == "system")
        .map(|m| m["content"].as_str().unwrap_or_default().to_owned())
        .collect()
}

#[test]
fn her_character_comes_before_what_she_knows() {
    let ollama = FakeOllama::start(vec![Reply::Stream(vec![say("네, 보스."), done("stop")])]);
    let folder = Folder::new();
    let brain = brain(&ollama.url, &folder);
    let (session, lease) = open(&brain, "desk-character");
    brain
        .create_turn(&session, &request(&lease, None), &mut |_| {})
        .unwrap();

    let requests = ollama.requests();
    let background = system_texts(&requests[0].1)
        .into_iter()
        .find(|t| t.starts_with("Background from the desk"))
        .expect("the desk's background");
    let lines: Vec<&str> = background.lines().collect();
    assert_eq!(
        lines[1..7],
        [
            "How to speak, as the person set you up:",
            "- You are Eris: calm, with a little dry wit.",
            "- Call the person \"보스\".",
            "- Keep answers to one or two short sentences.",
            "What you know about the person:",
            "- The person's office is on the third floor.",
        ],
        "{background}"
    );
}

#[cfg(unix)]
#[test]
fn the_prompt_defers_its_length_to_her_setup() {
    use std::fs;
    use std::os::unix::fs::PermissionsExt;

    use desk_brain_local::{ClaudeCodeOptions, LocalBrain};

    const FAKE: &str = r#"#!/bin/sh
dir="$(dirname "$0")"
if [ "$1" = "--version" ]; then echo "9.9.9 (Claude Code)"; exit 0; fi
printf '%s\n' "$@" > "$dir/args"
cat > /dev/null
echo '{"type":"result","is_error":false,"result":"","structured_output":{"say":"Done.","calls":[]}}'
"#;
    let folder = Folder::new();
    let bin = folder.path().join("bin");
    fs::create_dir_all(&bin).unwrap();
    let program = bin.join("claude");
    fs::write(&program, FAKE).unwrap();
    fs::set_permissions(&program, fs::Permissions::from_mode(0o755)).unwrap();
    let options = ClaudeCodeOptions::new(&program).with_stream(false);
    let brain = LocalBrain::claude_code(folder.path().join("brain"), options).unwrap();
    let (session, lease) = open(&brain, "desk-character-claude");
    let tool = ToolDefinition {
        name: "desk-tools".to_owned(),
        description: "Every tool of the desk.".to_owned(),
        schema: json!({ "type": "object" }).as_object().cloned().unwrap(),
    };
    brain
        .create_turn(&session, &request(&lease, Some(vec![tool])), &mut |_| {})
        .unwrap();

    let args = fs::read_to_string(bin.join("args")).unwrap();
    let prompt = args.split_whitespace().collect::<Vec<_>>().join(" ");
    assert!(!prompt.contains("Speak briefly and plainly"), "{prompt}");
    assert!(
        prompt.contains("as long as the desk's setup for how to speak says"),
        "{prompt}"
    );
}

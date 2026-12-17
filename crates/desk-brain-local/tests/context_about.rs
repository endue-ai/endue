//! The app Eris lives in and the computer it runs on (Desk ADR 0795): the desk sends them as facts
//! of the turn's context (`desk.about.app`, `desk.about.computer`), and the model reads them under
//! a heading of their own, after her character and before what the desk knows about the person.

mod support;

use desk_brain::{Brain, ContentPart, ContextFact, TurnContext, TurnRequest, UserMessage};
use serde_json::Value;
use support::{FakeOllama, Folder, Reply, brain, done, open, say};

fn fact(id: &str, text: &str) -> ContextFact {
    ContextFact {
        id: id.to_owned(),
        text: text.to_owned(),
    }
}

#[test]
fn the_app_and_the_computer_come_under_their_own_heading() {
    let ollama = FakeOllama::start(vec![Reply::Stream(vec![say("0.7.0이에요."), done("stop")])]);
    let folder = Folder::new();
    let brain = brain(&ollama.url, &folder);
    let (session, lease) = open(&brain, "desk-about");
    let request = TurnRequest {
        lease_id: lease.clone(),
        message: UserMessage {
            role: Default::default(),
            content: vec![ContentPart::text("지금 버전 뭐야?")],
        },
        tools: None,
        tool_choice: None,
        context: Some(TurnContext {
            facts: Some(vec![
                fact("f1", "The person's office is on the third floor."),
                fact("desk.about.app", "You live in endue: version 0.7.0."),
                fact("desk.eris.persona", "You are Eris."),
                fact("desk.about.computer", "This computer is a MacBook Pro."),
            ]),
            episodes: None,
            working: None,
        }),
        parallel_tool_calls: None,
    };
    brain.create_turn(&session, &request, &mut |_| {}).unwrap();

    let requests = ollama.requests();
    let messages = requests[0].1["messages"].as_array().unwrap().clone();
    let background = messages
        .iter()
        .filter(|m| m["role"] == "system")
        .filter_map(|m| m["content"].as_str().map(str::to_owned))
        .find(|t| t.starts_with("Background from the desk"))
        .expect("the desk's background");
    let lines: Vec<&str> = background.lines().collect();
    assert_eq!(
        lines[1..8],
        [
            "How to speak, as the person set you up:",
            "- You are Eris.",
            "The app you live in and the computer it runs on:",
            "- You live in endue: version 0.7.0.",
            "- This computer is a MacBook Pro.",
            "What you know about the person:",
            "- The person's office is on the third floor.",
        ],
        "{background}"
    );
    let last = messages.last().map(|m| m["content"].clone());
    assert_eq!(last, Some(Value::from("지금 버전 뭐야?")));
}

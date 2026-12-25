//! A model that takes no forced tool call (Claude from 5.5 on refuses one with a 400): the request is
//! asked once more without it, since what it is told asks for the call too, and is sent that way from
//! then on. A refusal that has nothing to do with it is not asked again.

#[path = "support/openai.rs"]
mod fake;
#[path = "support/mod.rs"]
mod support;

use desk_brain::{
    Brain, BrainFailure, ContentPart, ToolChoice, ToolDefinition, TurnEvent, TurnRequest,
    UserMessage,
};
use desk_brain_local::{LocalBrain, Model, OpenAiCompatible, OpenAiOptions};
use fake::{Answer, FakeOpenAi, call, finish, listed, text};
use serde_json::{Value, json};
use support::{Folder, open};

/// What Claude Sonnet 5.5 answers a forced call with.
const NOT_FORCED: &str = r#"tool_choice: type "tool" and "any" are not supported for this model."#;

fn server(answers: Vec<Answer>) -> FakeOpenAi {
    FakeOpenAi::start(listed("lab-model", json!({})), answers)
}

fn model(server: &FakeOpenAi) -> OpenAiCompatible {
    OpenAiCompatible::new(OpenAiOptions::new(&server.url, "lab-model")).unwrap()
}

fn refused(status: u16, message: &str) -> Answer {
    let body = json!({ "error": { "message": message, "code": status } });
    Answer::Error(status, body.to_string())
}

fn called() -> Answer {
    Answer::Events(vec![
        call(0, Some("c-1"), Some("explain"), "{\"words\":\"설명\"}"),
        finish("tool_calls"),
    ])
}

fn tool() -> Value {
    json!({ "type": "function", "function": {
        "name": "explain", "description": "Explain it.", "parameters": { "type": "object" } } })
}

/// Ask `model` for a call of `explain`: the names it called, or why there is no answer.
fn ask(model: &OpenAiCompatible) -> Result<Vec<String>, BrainFailure> {
    let messages = [json!({ "role": "user", "content": "이 컨테이너가 왜 멈췄어?" })];
    let answer = model.chat(&[tool()], true, &messages, &mut |_| ())?;
    Ok(answer.calls.into_iter().map(|call| call.name).collect())
}

/// The `tool_choice` of each chat request so far; `Null` where none was sent.
fn choices(server: &FakeOpenAi) -> Vec<Value> {
    let chats = server.chats().into_iter();
    chats.map(|c| c.body["tool_choice"].clone()).collect()
}

#[test]
fn a_refused_forced_call_is_asked_without_it_and_never_forced_again() {
    let server = server(vec![refused(400, NOT_FORCED), called(), called()]);
    let model = model(&server);
    assert_eq!(ask(&model).unwrap(), ["explain"]);
    assert_eq!(ask(&model).unwrap(), ["explain"]);
    assert_eq!(
        choices(&server),
        [json!("required"), Value::Null, Value::Null]
    );
    // Nothing else of the request changed: the tool is still offered.
    let chats = server.chats();
    let mut first = chats[0].body.clone();
    first.as_object_mut().unwrap().remove("tool_choice");
    assert_eq!(first, chats[1].body);
    assert_eq!(chats[2].body["tools"], json!([tool()]));
}

#[test]
fn a_gateway_that_hides_the_reason_is_asked_without_it_each_time() {
    // The words name no tool choice, so nothing is learned about the model.
    for status in [400, 404, 422] {
        let hidden = || refused(status, "Provider returned error");
        let server = server(vec![hidden(), called(), hidden(), called()]);
        let model = model(&server);
        assert_eq!(ask(&model).unwrap(), ["explain"], "{status}");
        assert_eq!(ask(&model).unwrap(), ["explain"], "{status}");
        let forced = json!("required");
        let sent = [forced.clone(), Value::Null, forced, Value::Null];
        assert_eq!(choices(&server), sent, "{status}");
    }
}

#[test]
fn a_model_that_takes_a_forced_call_keeps_getting_it() {
    let server = server(vec![called(), called()]);
    let model = model(&server);
    ask(&model).unwrap();
    ask(&model).unwrap();
    assert_eq!(choices(&server), [json!("required"), json!("required")]);
}

#[test]
fn a_request_refused_both_ways_says_why_the_second_was_and_learns_nothing() {
    let server = server(vec![
        refused(400, NOT_FORCED),
        refused(400, "messages: at least one message is required"),
        called(),
    ]);
    let model = model(&server);
    let Err(BrainFailure::Unreachable(why)) = ask(&model) else {
        panic!("it was refused")
    };
    assert!(why.contains("at least one message"), "{why}");
    assert_eq!(server.chats().len(), 2, "it is not asked a third time");
    ask(&model).unwrap();
    assert_eq!(choices(&server)[2], json!("required"));
}

#[test]
fn what_is_refused_for_another_reason_is_not_asked_again() {
    let too_long = "prompt is too long: 213462 tokens > 200000 maximum";
    let others = [
        refused(400, too_long),
        refused(401, "tool_choice"),
        refused(403, "tool_choice"),
        refused(429, "slow down"),
        refused(500, "tool_choice"),
        refused(503, "busy"),
    ];
    for (at, other) in others.into_iter().enumerate() {
        let server = server(vec![other, called()]);
        assert!(ask(&model(&server)).is_err(), "{at}");
        assert_eq!(server.chats().len(), 1, "{at}");
    }
}

#[test]
fn a_refused_request_that_forced_nothing_is_not_asked_again() {
    let server = server(vec![refused(400, NOT_FORCED), called()]);
    let hello = [json!({ "role": "user", "content": "안녕" })];
    let answered = model(&server).chat(&[tool()], false, &hello, &mut |_| ());
    assert!(answered.is_err());
    assert_eq!(server.chats().len(), 1);
}

#[test]
fn the_check_says_that_such_a_model_calls_tools() {
    let checked = Answer::Events(vec![
        call(0, Some("c-1"), Some("desk_check"), "{\"ok\":true}"),
        finish("tool_calls"),
    ]);
    let calls = server(vec![refused(400, NOT_FORCED), checked]);
    let found = model(&calls).check();
    assert!(found.ok, "{found:?}");
    assert_eq!((found.tools, found.error), (Some(true), None));

    // One that takes no tools at all still answers in words only.
    let none = || refused(400, "this model does not support tools");
    let words = Answer::Events(vec![text("Yes."), finish("stop")]);
    let words = server(vec![none(), none(), words]);
    let found = model(&words).check();
    assert!(found.ok, "{found:?}");
    assert_eq!(found.tools, Some(false));
    assert!(found.error.unwrap().contains("does not support tools"));
}

#[test]
fn a_turn_that_names_its_tool_gets_the_call() {
    let server = server(vec![refused(400, NOT_FORCED), called()]);
    let folder = Folder::new();
    let brain =
        LocalBrain::with_model(folder.path(), "lab-model", Box::new(model(&server))).unwrap();
    let (session, lease) = open(&brain, "desk-a");
    let explain: ToolDefinition = serde_json::from_value(json!({
        "name": "explain", "description": "Explain it.", "schema": { "type": "object" } }))
    .unwrap();
    let choice: ToolChoice =
        serde_json::from_value(json!({ "type": "tool", "name": "explain" })).unwrap();
    let request = TurnRequest {
        lease_id: lease,
        message: UserMessage {
            role: Default::default(),
            content: vec![ContentPart::text("이 컨테이너가 왜 멈췄어?".to_owned())],
        },
        tools: Some(vec![explain]),
        tool_choice: Some(choice),
        context: None,
        parallel_tool_calls: None,
    };
    let mut calls = Vec::new();
    let mut started = 0;
    let turn = brain.create_turn(&session, &request, &mut |event| match event {
        TurnEvent::TurnStarted(_) => started += 1,
        TurnEvent::ToolCall(call) => calls.push(Value::Object(call.call.arguments)),
        _ => {}
    });
    turn.unwrap();
    assert_eq!(calls, [json!({ "words": "설명" })]);
    assert_eq!(started, 1, "the turn starts once");
    // What asks for the call when nothing forces it.
    let told = server.chats()[1].body["messages"].to_string();
    assert!(
        told.contains("Answer only by calling the tool explain"),
        "{told}"
    );
}

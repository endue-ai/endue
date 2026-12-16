//! A turn whose client runs calls together (`parallelToolCalls`, ADR 0776): every call of the
//! model's answer goes out at once, each result but the last is answered with `tool_call` alone, and
//! the last one sends the conversation on.

mod support;

use desk_brain::{Brain, BrainFailure};
use serde_json::{Value, json};
use support::{
    FakeOllama, Folder, Reply, brain, calls, done, kinds, open, refused, said, say, submit, text,
};

/// A turn on `text` whose calls the client runs together.
fn together(
    brain: &impl Brain,
    session: &str,
    lease: &str,
    text: &str,
) -> (Result<(), BrainFailure>, Vec<Value>) {
    let mut request = said(text, lease);
    request.parallel_tool_calls = Some(true);
    let mut events = Vec::new();
    let result = brain.create_turn(session, &request, &mut |event| {
        events.push(serde_json::to_value(event).unwrap());
    });
    (result, events)
}

#[test]
fn every_call_of_an_answer_goes_out_at_once() {
    let ollama = FakeOllama::start(vec![
        Reply::Stream(vec![
            calls(&[
                ("close", json!({ "window": "w1" })),
                ("close", json!({ "window": "w2" })),
                ("close", json!({ "window": "w3" })),
            ]),
            done("stop"),
        ]),
        Reply::Stream(vec![say("Closed all three."), done("stop")]),
    ]);
    let folder = Folder::new();
    let brain = brain(&ollama.url, &folder);
    let (session, lease) = open(&brain, "desk-a");

    let (result, events) = together(&brain, &session, &lease, "close them");
    result.unwrap();
    assert_eq!(
        kinds(&events),
        [
            "turn.started",
            "tool.call",
            "tool.call",
            "tool.call",
            "turn.completed"
        ]
    );
    assert_eq!(events[4]["stopReason"], "tool_call");
    let turn_id = events[0]["turnId"].as_str().unwrap().to_owned();
    let ids: Vec<String> = events[1..4]
        .iter()
        .map(|e| e["call"]["callId"].as_str().unwrap().to_owned())
        .collect();
    let windows: Vec<&Value> = events[1..4]
        .iter()
        .map(|e| &e["call"]["arguments"]["window"])
        .collect();
    assert_eq!(windows, [&json!("w1"), &json!("w2"), &json!("w3")]);

    // Results go in the order of the calls.
    let early = submit(&brain, &session, &turn_id, &lease, &ids[1], json!("ok"));
    assert_eq!(refused(early.0), (404, "not_found".to_owned()));

    for id in &ids[..2] {
        let (result, events) = submit(&brain, &session, &turn_id, &lease, id, json!("ok"));
        result.unwrap();
        assert_eq!(kinds(&events), ["turn.completed"], "no call goes out again");
        assert_eq!(events[0]["stopReason"], "tool_call");
    }
    assert_eq!(
        ollama.requests().len(),
        1,
        "no request until every result is in"
    );

    let (result, events) = submit(&brain, &session, &turn_id, &lease, &ids[2], json!("ok"));
    result.unwrap();
    assert_eq!(kinds(&events), ["text.delta", "turn.completed"]);
    assert_eq!(text(&events), "Closed all three.");
    let messages = &ollama.requests()[1].1["messages"];
    let results: Vec<&Value> = messages
        .as_array()
        .unwrap()
        .iter()
        .filter(|m| m["role"] == "tool")
        .collect();
    assert_eq!(results.len(), 3);
}

#[test]
fn the_calls_of_the_next_answer_go_out_together_too() {
    let ollama = FakeOllama::start(vec![
        Reply::Stream(vec![calls(&[("look", json!({}))]), done("stop")]),
        Reply::Stream(vec![
            calls(&[
                ("open", json!({ "id": "a" })),
                ("open", json!({ "id": "b" })),
            ]),
            done("stop"),
        ]),
    ]);
    let folder = Folder::new();
    let brain = brain(&ollama.url, &folder);
    let (session, lease) = open(&brain, "desk-a");

    let (result, events) = together(&brain, &session, &lease, "open both");
    result.unwrap();
    let turn_id = events[0]["turnId"].as_str().unwrap().to_owned();
    let look = events[1]["call"]["callId"].as_str().unwrap().to_owned();
    let (result, events) = submit(&brain, &session, &turn_id, &lease, &look, json!([]));
    result.unwrap();
    assert_eq!(kinds(&events), ["tool.call", "tool.call", "turn.completed"]);
}

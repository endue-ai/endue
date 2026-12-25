//! Turns: the model's stream becomes contract events, the conversation carries over, and tool calls
//! go out one at a time with their results sent back to the model.

mod support;

use desk_brain::{
    Brain, ContentPart, ImageMediaType, ImagePart, SENT_AS_PICTURE, ToolResultRequest,
};
use desk_brain_local::{LocalBrain, LocalBrainOptions};
use serde_json::json;
use support::{
    FakeOllama, Folder, MODEL, Reply, brain, calls, done, kinds, open, refused, say, submit, text,
    turn,
};

use support::brain as brain_at;

#[test]
fn a_turn_streams_the_model_text_as_contract_events() {
    let ollama = FakeOllama::start(vec![Reply::Stream(vec![
        say("Hel"),
        say("lo"),
        done("stop"),
    ])]);
    let folder = Folder::new();
    let brain = brain(&ollama.url, &folder);
    let (session, lease) = open(&brain, "desk-a");

    let (result, events) = turn(&brain, &session, &lease, "hi");
    result.unwrap();
    assert_eq!(
        kinds(&events),
        ["turn.started", "text.delta", "text.delta", "turn.completed"]
    );
    assert_eq!(text(&events), "Hello");
    assert_eq!(events[3]["stopReason"], "end_turn");
    let turn_id = &events[0]["turnId"];
    assert!(events.iter().all(|e| &e["turnId"] == turn_id));

    let requests = ollama.requests();
    assert_eq!(requests.len(), 1);
    let (path, body) = &requests[0];
    assert_eq!(path, "/api/chat");
    assert_eq!(body["model"], MODEL);
    assert_eq!(body["stream"], true);
    assert_eq!(
        body["messages"],
        json!([{ "role": "user", "content": "hi" }])
    );
}

#[test]
fn the_next_turn_carries_the_conversation() {
    let ollama = FakeOllama::start(vec![
        Reply::Stream(vec![say("Hello"), done("stop")]),
        Reply::Stream(vec![say("Still here"), done("stop")]),
    ]);
    let folder = Folder::new();
    let brain = brain(&ollama.url, &folder);
    let (session, lease) = open(&brain, "desk-a");

    let (result, first) = turn(&brain, &session, &lease, "hi");
    result.unwrap();
    let (result, events) = turn(&brain, &session, &lease, "again");
    result.unwrap();
    assert_eq!(text(&events), "Still here");
    assert_ne!(
        events[0]["turnId"], first[0]["turnId"],
        "every turn has its own id"
    );

    assert_eq!(
        ollama.requests()[1].1["messages"],
        json!([
            { "role": "user", "content": "hi" },
            { "role": "assistant", "content": "Hello" },
            { "role": "user", "content": "again" },
        ])
    );
}

#[test]
fn tool_calls_stop_the_turn_and_their_results_go_back_to_the_model() {
    let ollama = FakeOllama::start(vec![
        Reply::Stream(vec![
            say("Checking. "),
            calls(&[("echo", json!({ "text": "a" })), ("clock", json!({}))]),
            done("stop"),
        ]),
        Reply::Stream(vec![say("Both done."), done("stop")]),
    ]);
    let folder = Folder::new();
    let tools = vec![json!({ "type": "function",
        "function": { "name": "echo", "parameters": { "type": "object" } } })];
    let options = LocalBrainOptions::new(MODEL)
        .with_base_url(&ollama.url)
        .with_tools(tools.clone());
    let brain = LocalBrain::open(folder.path(), options).unwrap();
    let (session, lease) = open(&brain, "desk-a");

    let (result, events) = turn(&brain, &session, &lease, "check");
    result.unwrap();
    assert_eq!(
        kinds(&events),
        ["turn.started", "text.delta", "tool.call", "turn.completed"]
    );
    assert_eq!(events[2]["call"]["name"], "echo");
    assert_eq!(events[2]["call"]["arguments"], json!({ "text": "a" }));
    assert_eq!(events[3]["stopReason"], "tool_call");
    let turn_id = events[0]["turnId"].as_str().unwrap().to_owned();
    let first = events[2]["call"]["callId"].as_str().unwrap().to_owned();
    assert_eq!(ollama.requests()[0].1["tools"], json!(tools));

    // Only the call that is out can be answered.
    let wrong = submit(&brain, &session, &turn_id, &lease, "call-x", json!(1));
    assert_eq!(refused(wrong.0), (404, "not_found".to_owned()));

    let (result, events) = submit(
        &brain,
        &session,
        &turn_id,
        &lease,
        &first,
        json!({ "text": "a" }),
    );
    result.unwrap();
    assert_eq!(kinds(&events), ["tool.call", "turn.completed"]);
    assert_eq!(events[0]["turnId"], turn_id.as_str());
    assert_eq!(events[0]["call"]["name"], "clock");
    assert_eq!(events[0]["call"]["arguments"], json!({}));
    assert_eq!(events[1]["stopReason"], "tool_call");
    let second = events[0]["call"]["callId"].as_str().unwrap().to_owned();
    assert_ne!(first, second);
    assert_eq!(
        ollama.requests().len(),
        1,
        "no request until every result is in"
    );

    let (result, events) = submit(&brain, &session, &turn_id, &lease, &second, json!("12:00"));
    result.unwrap();
    assert_eq!(kinds(&events), ["text.delta", "turn.completed"]);
    assert_eq!(text(&events), "Both done.");
    assert_eq!(events[1]["stopReason"], "end_turn");
    assert!(events.iter().all(|e| e["turnId"] == turn_id.as_str()));

    // The line on what tools answer leads both requests; the second adds the calls and results.
    let requests = ollama.requests();
    let led = &requests[0].1["messages"][0];
    assert_eq!(led["role"], "system");
    assert_eq!(
        requests[1].1["messages"],
        json!([
            led,
            { "role": "user", "content": "check" },
            { "role": "assistant", "content": "Checking. ", "tool_calls": [
                { "function": { "name": "echo", "arguments": { "text": "a" } } },
                { "function": { "name": "clock", "arguments": {} } },
            ] },
            { "role": "tool", "tool_name": "echo", "content": "{\"text\":\"a\"}" },
            { "role": "tool", "tool_name": "clock", "content": "12:00" },
        ])
    );
    let finished = submit(&brain, &session, &turn_id, &lease, &second, json!("again"));
    assert_eq!(refused(finished.0), (404, "not_found".to_owned()));
}

/// The turn's choice asks for a call once: after its result nothing asks for that call again, or a
/// model would make it over and over, and what the tools answer stays data.
#[test]
fn a_turn_that_must_call_a_tool_is_asked_for_it_once() {
    let ollama = FakeOllama::start(vec![
        Reply::Stream(vec![calls(&[("clock", json!({}))]), done("stop")]),
        Reply::Stream(vec![say("Noon."), done("stop")]),
    ]);
    let folder = Folder::new();
    let brain = brain(&ollama.url, &folder);
    let (session, lease) = open(&brain, "desk-a");
    let mut request = support::said("what time is it?", &lease);
    request.tools = serde_json::from_value(json!([
        { "name": "clock", "description": "The time.", "schema": { "type": "object" } }
    ]))
    .unwrap();
    request.tool_choice =
        serde_json::from_value(json!({ "type": "tool", "name": "clock" })).unwrap();
    let mut events = Vec::new();
    let mut on = |event: desk_brain::TurnEvent| events.push(serde_json::to_value(event).unwrap());
    brain.create_turn(&session, &request, &mut on).unwrap();
    let turn_id = events[0]["turnId"].as_str().unwrap().to_owned();
    let call = events[1]["call"]["callId"].as_str().unwrap().to_owned();
    let (result, _) = submit(&brain, &session, &turn_id, &lease, &call, json!("12:00"));
    result.unwrap();

    let requests = ollama.requests();
    let led = |n: usize| requests[n].1["messages"][0]["content"].as_str().unwrap();
    assert!(led(0).contains("calling the tool clock"), "{}", led(0));
    assert!(!led(1).contains("calling the tool"), "{}", led(1));
    assert!(led(1).starts_with("What a tool answers"), "{}", led(1));
    assert!(led(0).starts_with(led(1)), "the one begins as the other");
}

#[test]
fn a_length_stop_is_max_tokens() {
    let ollama = FakeOllama::start(vec![Reply::Stream(vec![say("Long"), done("length")])]);
    let folder = Folder::new();
    let brain = brain(&ollama.url, &folder);
    let (session, lease) = open(&brain, "desk-a");

    let (result, events) = turn(&brain, &session, &lease, "go on");
    result.unwrap();
    assert_eq!(events.last().unwrap()["stopReason"], "max_tokens");
}

#[test]
fn a_model_named_for_an_agent_asks_for_its_tools_as_that_agent() {
    let ollama = FakeOllama::start(vec![Reply::Stream(vec![
        calls(&[("endue_git_state", json!({}))]),
        done("stop"),
    ])]);
    let folder = Folder::new();
    let named = LocalBrainOptions::new(MODEL).with_base_url(&ollama.url);
    let brain = LocalBrain::open(folder.path(), named.with_agent("local")).unwrap();
    let (session, lease) = open(&brain, "desk-a");
    let (result, events) = turn(&brain, &session, &lease, "which branch?");
    result.unwrap();
    assert_eq!(events[1]["call"]["name"], "endue_git_state");
    assert_eq!(events[1]["call"]["agentId"], "local");

    let other = Folder::new();
    let without = FakeOllama::start(vec![Reply::Stream(vec![
        calls(&[("echo", json!({}))]),
        done("stop"),
    ])]);
    let plain = LocalBrain::open(
        other.path(),
        LocalBrainOptions::new(MODEL).with_base_url(&without.url),
    )
    .unwrap();
    let (session, lease) = open(&plain, "desk-a");
    let (_, events) = turn(&plain, &session, &lease, "hi");
    assert!(events[1]["call"].get("agentId").is_none(), "{}", events[1]);

    let colon = LocalBrainOptions::new(MODEL).with_agent("agent:x");
    let bad = LocalBrain::open(other.path(), colon.with_base_url(&ollama.url));
    assert!(bad.is_err());
}

#[test]
fn the_turn_context_reaches_the_model_as_a_system_message() {
    let ollama = FakeOllama::start(vec![Reply::Stream(vec![say("pnpm"), done("stop")])]);
    let folder = Folder::new();
    let brain = brain(&ollama.url, &folder);
    let (session, lease) = open(&brain, "desk-a");
    let mut request = support::said("which package manager do I use?", &lease);
    request.context = Some(
        serde_json::from_value(json!({
            "facts": [{ "id": "fact_01", "text": "Prefers pnpm over npm" }],
            "episodes": [{ "at": "2026-11-04T10:30:00.000Z", "asked": "check my mail",
                "answered": "Two new messages." }],
            "working": { "now": "2026-11-05T09:00:00.000+09:00", "surfaces": ["Notes"],
                "commands": ["endue.mail.latest"] }
        }))
        .unwrap(),
    );
    brain.create_turn(&session, &request, &mut |_| {}).unwrap();

    let (_, body) = &ollama.requests()[0];
    let messages = body["messages"].as_array().unwrap();
    assert_eq!(messages.len(), 2, "{messages:?}");
    assert_eq!(messages[0]["role"], "system");
    let background = messages[0]["content"].as_str().unwrap();
    for part in [
        "Prefers pnpm over npm",
        "- Wednesday 2026-11-04 10:30, UTC: the person asked \"check my mail\"",
        "Two new messages.",
        // What the desk could open is not what is open on it.
        "Apps on this desk that can open a window, open now or not: Notes.",
        "endue.mail.latest",
        "It is Thursday 2026-11-05 09:00, UTC+09:00 now, by the person's clock.",
    ] {
        assert!(background.contains(part), "{part} in {background}");
    }
    assert_eq!(
        messages[1],
        json!({ "role": "user", "content": "which package manager do I use?" })
    );

    // The background goes with its turn only: the next turn's history holds none of it.
    let next = FakeOllama::start(vec![Reply::Stream(vec![say("ok"), done("stop")])]);
    let again = support::brain(&next.url, &folder);
    let (result, _) = turn(&again, &session, &lease, "thanks");
    result.unwrap();
    let (_, body) = &next.requests()[0];
    assert!(
        body["messages"]
            .as_array()
            .unwrap()
            .iter()
            .all(|m| m["role"] != "system"),
        "{body}"
    );
}

const PNG: &str = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";

#[test]
fn an_image_goes_to_the_model_in_its_images_field() {
    let ollama = FakeOllama::seeing(vec![
        Reply::Stream(vec![calls(&[("look", json!({}))]), done("stop")]),
        Reply::Stream(vec![say("A red dot."), done("stop")]),
    ]);
    let folder = Folder::new();
    let brain = brain(&ollama.url, &folder);
    let (session, lease) = open(&brain, "desk-a");
    let shown = brain.get_session(&session).unwrap();
    assert_eq!(shown.capabilities.and_then(|c| c.images), Some(true));

    let (result, events) = turn(&brain, &session, &lease, "what is on screen?");
    result.unwrap();
    let turn_id = events[0]["turnId"].as_str().unwrap().to_owned();
    let call = events.iter().find(|e| e["type"] == "tool.call").unwrap();
    let call_id = call["call"]["callId"].as_str().unwrap().to_owned();
    let request = ToolResultRequest {
        lease_id: lease.clone(),
        call_id,
        output: json!({ "image": SENT_AS_PICTURE, "mediaType": "image/png" }),
        content: Some(vec![ContentPart::Image(ImagePart::new(
            ImageMediaType::ImagePng,
            PNG,
        ))]),
        is_error: None,
        tools: None,
        work: None,
    };
    brain
        .submit_tool_result(&session, &turn_id, &request, &mut |_| {})
        .unwrap();

    let asked = &ollama.requests()[1].1["messages"];
    let result = asked.as_array().unwrap().last().unwrap();
    assert_eq!(result["role"], "tool");
    assert_eq!(result["images"], json!([PNG]));
    assert!(!result["content"].as_str().unwrap().contains(PNG));
    // The conversation keeps the words, never the bytes.
    for entry in std::fs::read_dir(folder.path()).unwrap() {
        let kept = std::fs::read_to_string(entry.unwrap().path()).unwrap_or_default();
        assert!(!kept.contains(PNG));
    }

    // A model without the vision capability gets the words and one line.
    let blind = FakeOllama::start(vec![Reply::Stream(vec![
        say("I cannot see it."),
        done("stop"),
    ])]);
    let other = Folder::new();
    let brain = brain_at(&blind.url, &other);
    let (session, lease) = open(&brain, "desk-a");
    let shown = brain.get_session(&session).unwrap();
    assert_eq!(shown.capabilities.and_then(|c| c.images), Some(false));
    let mut request = support::said("what is this?", &lease);
    request
        .message
        .content
        .push(ContentPart::Image(ImagePart::new(
            ImageMediaType::ImagePng,
            PNG,
        )));
    brain.create_turn(&session, &request, &mut |_| {}).unwrap();
    let message = &blind.requests()[0].1["messages"][0];
    assert!(message.get("images").is_none());
    assert!(message["content"].as_str().unwrap().contains("left out"));
}

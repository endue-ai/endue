//! A turn that ends with the words its last call brought (`Brain::end_turn`, ADR 0991): the model is not
//! asked again, and the conversation reads afterwards as if it had answered them.

mod scripted;
mod support;

use desk_brain::{
    Brain, BrainFailure, Closes, ContentPart, ImageMediaType, ImagePart, ToolResultRequest,
};
use desk_brain_local::LocalBrain;
use scripted::{LINE, Script, Talk};
use serde_json::{Value, json};
use std::sync::atomic::Ordering;
use support::{
    Contract, FakeOllama, Folder, MODEL, Reply, acquire, brain, calls, done, kinds, open, options,
    refused, said, say, submit, text, turn,
};

const WORDS: &str = "로그인을 눌렀어요.";

/// The result of call `call_id`, as the desk sends it.
fn result(lease: &str, call_id: &str) -> ToolResultRequest {
    ToolResultRequest {
        lease_id: lease.to_owned(),
        call_id: call_id.to_owned(),
        output: json!({ "done": ["1 pressed Button “로그인”, changed"], "settled": true }),
        content: None,
        is_error: None,
        tools: None,
        work: None,
    }
}

/// End `turn_id` with `words` on `request`; every event is checked against the contract.
fn end(
    brain: &LocalBrain,
    (session, turn_id): (&str, &str),
    request: &ToolResultRequest,
    words: &str,
) -> (Result<bool, BrainFailure>, Vec<Value>) {
    let contract = Contract::new();
    let mut events = Vec::new();
    let ended = brain.end_turn(session, turn_id, request, words, &mut |event| {
        let event = serde_json::to_value(event).unwrap();
        contract.check("TurnEvent", &event);
        events.push(event);
    });
    (ended, events)
}

fn id<'e>(event: &'e Value, of: &str) -> &'e str {
    let from = if of == "callId" {
        &event["call"]
    } else {
        event
    };
    from[of].as_str().unwrap()
}

/// The messages of the last request, the desk's own lines aside: who said it, and what.
fn told(ollama: &FakeOllama) -> Vec<(String, String)> {
    let requests = ollama.requests();
    let messages = requests.last().unwrap().1["messages"].as_array().unwrap();
    let kept = messages.iter().filter(|m| m["role"] != "system");
    kept.map(|m| {
        let content = m["content"].as_str().unwrap_or_default().to_owned();
        (m["role"].as_str().unwrap().to_owned(), content)
    })
    .collect()
}

#[test]
fn the_words_end_the_turn_and_the_next_line_reads_them_as_her_answer() {
    let press = json!({ "steps": [{ "press": "로그인" }] });
    let ollama = FakeOllama::start(vec![
        Reply::Stream(vec![calls(&[("steps", press.clone())]), done("stop")]),
        Reply::Stream(vec![say("네."), done("stop")]),
    ]);
    let folder = Folder::new();
    let first = brain(&ollama.url, &folder);
    let (session, lease) = open(&first, "desk-a");
    let (ran, events) = turn(&first, &session, &lease, "로그인 눌러 줘");
    ran.unwrap();
    let turn_id = id(&events[0], "turnId").to_owned();
    let request = result(&lease, id(&events[1], "callId"));

    let (ended, events) = end(&first, (&session, &turn_id), &request, WORDS);
    assert!(ended.unwrap());
    assert_eq!(kinds(&events), ["text.delta", "turn.completed"]);
    assert_eq!(text(&events), WORDS);
    assert_eq!(events[1]["stopReason"], "end_turn");
    assert_eq!(ollama.requests().len(), 1, "the model is not asked again");

    // It is over: neither the words nor the result go in a second time.
    let (again, events) = end(&first, (&session, &turn_id), &request, WORDS);
    assert_eq!(refused(again.map(drop)), (404, "not_found".to_owned()));
    assert!(events.is_empty());
    let late = submit(
        &first,
        &session,
        &turn_id,
        &lease,
        &request.call_id,
        json!("ok"),
    );
    assert_eq!(refused(late.0), (404, "not_found".to_owned()));

    // It lasts a restart, and the next line goes on from it.
    drop(first);
    let next = brain(&ollama.url, &folder);
    let lease = next
        .acquire_lease(&session, &acquire("desk-a", 60, true))
        .unwrap()
        .lease_id;
    turn(&next, &session, &lease, "고마워").0.unwrap();
    let told = told(&ollama);
    let roles: Vec<&str> = told.iter().map(|(role, _)| role.as_str()).collect();
    assert_eq!(roles, ["user", "assistant", "tool", "assistant", "user"]);
    assert!(told[0].1.contains("로그인 눌러 줘"));
    assert!(told[2].1.contains("pressed Button"), "{}", told[2].1);
    assert_eq!(told[3].1, WORDS);
    let requests = ollama.requests();
    let called = requests[1].1["messages"].as_array().unwrap();
    let called = called.iter().find(|m| m["tool_calls"].is_array()).unwrap();
    assert_eq!(called["tool_calls"][0]["function"]["arguments"], press);
}

#[test]
fn a_turn_with_another_call_to_come_back_goes_on_as_ever() {
    let ollama = FakeOllama::start(vec![
        Reply::Stream(vec![
            calls(&[
                ("steps", json!({ "app": "Mail" })),
                ("steps", json!({ "app": "Notes" })),
            ]),
            done("stop"),
        ]),
        Reply::Stream(vec![say("Both are open."), done("stop")]),
    ]);
    let folder = Folder::new();
    let brain = brain(&ollama.url, &folder);
    let (session, lease) = open(&brain, "desk-a");
    let mut request = said("open both", &lease);
    request.parallel_tool_calls = Some(true);
    let mut events = Vec::new();
    brain
        .create_turn(&session, &request, &mut |event| {
            events.push(serde_json::to_value(event).unwrap());
        })
        .unwrap();
    let turn_id = id(&events[0], "turnId").to_owned();
    let ids: Vec<&str> = events[1..3].iter().map(|e| id(e, "callId")).collect();

    let (ended, said) = end(&brain, (&session, &turn_id), &result(&lease, ids[0]), WORDS);
    assert!(!ended.unwrap(), "the second result is still out");
    assert!(said.is_empty());
    // Nothing was kept of it: the first result goes back, then the last, and the model answers.
    for call in &ids {
        submit(&brain, &session, &turn_id, &lease, call, json!("ok"))
            .0
            .unwrap();
    }
    assert_eq!(told(&ollama).len(), 4, "the line, two calls, two results");
}

#[test]
fn the_last_of_several_calls_brings_the_end() {
    let ollama = FakeOllama::start(vec![
        Reply::Stream(vec![
            calls(&[("progress", json!({})), ("steps", json!({}))]),
            done("stop"),
        ]),
        Reply::Stream(vec![say("ok"), done("stop")]),
    ]);
    let folder = Folder::new();
    let brain = brain(&ollama.url, &folder);
    let (session, lease) = open(&brain, "desk-a");
    // A client that takes one call at a time gets the second with the first one's result.
    let (_, events) = turn(&brain, &session, &lease, "눌러 줘");
    let turn_id = id(&events[0], "turnId").to_owned();
    let first = id(&events[1], "callId").to_owned();
    let (_, events) = submit(&brain, &session, &turn_id, &lease, &first, json!("shown"));
    let last = result(&lease, id(&events[0], "callId"));
    let (ended, _) = end(&brain, (&session, &turn_id), &last, WORDS);
    assert!(ended.unwrap());
    turn(&brain, &session, &lease, "고마워").0.unwrap();
    let told = told(&ollama);
    let roles: Vec<&str> = told.iter().map(|(role, _)| role.as_str()).collect();
    let both = ["user", "assistant", "tool", "tool", "assistant", "user"];
    assert_eq!(roles, both, "each result once, in its place");
}

#[test]
fn what_the_contract_refuses_leaves_the_turn_waiting() {
    let ollama = FakeOllama::start(vec![
        Reply::Stream(vec![calls(&[("steps", json!({}))]), done("stop")]),
        Reply::Stream(vec![say("ok"), done("stop")]),
    ]);
    let folder = Folder::new();
    let brain = brain(&ollama.url, &folder);
    let (session, lease) = open(&brain, "desk-a");
    let (_, events) = turn(&brain, &session, &lease, "눌러 줘");
    let turn_id = id(&events[0], "turnId").to_owned();
    let good = result(&lease, id(&events[1], "callId"));
    let ids = (session.as_str(), turn_id.as_str());

    for (why, at, request, words, status) in [
        ("no words", ids, good.clone(), " \n", 400),
        ("no lease", ids, result("", &good.call_id), WORDS, 400),
        ("another call", ids, result(&lease, "call_99"), WORDS, 404),
        ("another turn", (ids.0, "turn_99"), good.clone(), WORDS, 404),
        ("no session", ("s_99", ids.1), good.clone(), WORDS, 404),
        (
            "a lease nobody holds",
            ids,
            result("lease_99", &good.call_id),
            WORDS,
            409,
        ),
    ] {
        let (ended, events) = end(&brain, at, &request, words);
        assert_eq!(refused(ended.map(drop)).0, status, "{why}");
        assert!(events.is_empty(), "{why}");
    }
    let (went, events) = submit(
        &brain,
        &session,
        &turn_id,
        &lease,
        &good.call_id,
        json!("ok"),
    );
    went.unwrap();
    assert_eq!(text(&events), "ok", "the model answers it as ever");
}

#[test]
fn a_picture_in_the_result_is_not_kept() {
    let ollama = FakeOllama::seeing(vec![
        Reply::Stream(vec![calls(&[("steps", json!({}))]), done("stop")]),
        Reply::Stream(vec![say("ok"), done("stop")]),
    ]);
    let folder = Folder::new();
    let brain = brain(&ollama.url, &folder);
    let (session, lease) = open(&brain, "desk-a");
    let (_, events) = turn(&brain, &session, &lease, "눌러 줘");
    let turn_id = id(&events[0], "turnId").to_owned();
    let mut request = result(&lease, id(&events[1], "callId"));
    request.content = Some(vec![ContentPart::Image(ImagePart {
        r#type: Default::default(),
        media_type: ImageMediaType::ImagePng,
        data: "iVBORw0KGgo=".to_owned(),
    })]);
    let (ended, _) = end(&brain, (&session, &turn_id), &request, WORDS);
    assert!(ended.unwrap());
    turn(&brain, &session, &lease, "고마워").0.unwrap();
    // As after any answer: she looks again when she needs to see it.
    let sent = ollama.requests()[1].1.to_string();
    assert!(!sent.contains("iVBORw0KGgo"), "{sent}");
}

#[test]
fn the_words_are_said_before_room_is_made() {
    let talk = Talk::new(Script {
        states: Some(16_384),
        ..Script::default()
    });
    // Two turns that fill more than half of the window, the last result of the second still to come.
    talk.turn("표를 읽는 코드를 먼저 봐 줘.", 10).unwrap();
    talk.script.calls.store(11, Ordering::SeqCst);
    let events = talk.begun(LINE, 10).unwrap();
    let turn_id = id(&events[0], "turnId").to_owned();
    let call = events.iter().rfind(|e| e["type"] == "tool.call").unwrap();
    let last = result(&talk.lease, id(call, "callId"));
    let notes = || {
        let asked = talk.script.asked.lock().unwrap();
        asked.iter().filter(|r| r.notes()).count()
    };
    let before = notes();
    let mut asked = Vec::new();
    let ended = talk
        .brain
        .end_turn(&talk.session, &turn_id, &last, WORDS, &mut |_| {
            asked.push(notes());
        });
    assert!(ended.unwrap());
    assert_eq!(asked, [before, before], "nobody waits for the notes");
    assert_eq!(notes(), before, "nor for the turn's end");
    assert!(
        talk.settle() && notes() > before,
        "the next line begins with room"
    );
}

#[test]
fn a_model_gives_them_with_its_check_and_with_its_acts_where_it_is_told_to() {
    let folder = Folder::new();
    let url = support::closed_url();
    assert_eq!(brain(&url, &folder).closes(), Closes::WithCheck);
    for closes in [Closes::Never, Closes::WithCheck, Closes::WithActs] {
        let told = LocalBrain::open(folder.path(), options(&url)).unwrap();
        let told = told.with_closes(closes);
        assert_eq!((told.closes(), told.model()), (closes, MODEL));
    }
}

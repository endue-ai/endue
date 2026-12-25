//! The desk's own words before a line (Desk ADR 0109) stay with that line (ADR 0975): every request of
//! its turn and the desk's check of it carry them, and the next line finds only what the person said.

mod support;

use desk_brain::{Brain, ContentPart, PERSON_SAYS, TurnRequest};
use serde_json::{Value, json};
use support::{FakeOllama, Folder, Reply, brain, calls, done, open, said, say, submit};

fn desk(windows: &str) -> String {
    format!("[The desk as the person sees it.]\n{windows}\n{PERSON_SAYS}")
}

fn line(lease: &str, words: &[&str]) -> TurnRequest {
    let mut request = said("", lease);
    request.message.content = words.iter().map(|w| ContentPart::text(*w)).collect();
    request
}

/// What the person's lines read in request `n`.
fn lines(ollama: &FakeOllama, n: usize) -> Vec<String> {
    let body = ollama.requests()[n].1.clone();
    let messages = body["messages"].as_array().unwrap().iter();
    assert!(
        messages.clone().all(|m| m.get("desk").is_none()),
        "the mark is the brain's own: {body}"
    );
    let theirs = messages.filter(|m| m["role"] == "user");
    theirs
        .map(|m| m["content"].as_str().unwrap().to_owned())
        .collect()
}

#[test]
fn an_earlier_line_leaves_the_desk_it_was_said_on() {
    let answers = |text: &str| Reply::Stream(vec![say(text), done("stop")]);
    let ollama = FakeOllama::start(vec![
        Reply::Stream(vec![calls(&[("tile", json!({}))]), done("stop")]),
        answers("정렬했어요."),
        answers("확인했어요."),
        answers("닫았어요."),
        answers("천만에요."),
    ]);
    let folder = Folder::new();
    let brain = brain(&ollama.url, &folder);
    let (session, lease) = open(&brain, "desk-a");
    let (six, five) = (desk("6 windows"), desk("5 windows"));
    let ask = |request: &TurnRequest| {
        let mut events: Vec<Value> = Vec::new();
        let mut hear = |event| events.push(serde_json::to_value(event).unwrap());
        brain.create_turn(&session, request, &mut hear).unwrap();
        events
    };

    let events = ask(&line(&lease, &[&six, "창 나란히 정렬해줘"]));
    let turn = events[0]["turnId"].as_str().unwrap().to_owned();
    let call = events[1]["call"]["callId"].as_str().unwrap().to_owned();
    let (result, _) = submit(&brain, &session, &turn, &lease, &call, json!("done"));
    result.unwrap();
    let whole = format!("{six}창 나란히 정렬해줘");
    assert_eq!(lines(&ollama, 0), std::slice::from_ref(&whole));
    assert_eq!(lines(&ollama, 1), std::slice::from_ref(&whole));

    // The desk asks the same line again, to have it checked: it is still about that desk.
    let check = desk("[Check it.]");
    ask(&line(&lease, &[&check, "창 나란히 정렬해줘"]));
    let checked = format!("{check}창 나란히 정렬해줘");
    assert_eq!(lines(&ollama, 2), [whole, checked]);

    ask(&line(&lease, &[&five, "하나 닫아줘"]));
    let now = format!("{five}하나 닫아줘");
    let said = "창 나란히 정렬해줘";
    assert_eq!(lines(&ollama, 3), [said, said, &now]);

    // A line that comes with no desk leaves none before it either.
    ask(&line(&lease, &["고마워"]));
    assert_eq!(lines(&ollama, 4), [said, said, "하나 닫아줘", "고마워"]);
}

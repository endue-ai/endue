//! Acceptance tests of #1278 (JV-08): a line from the phone goes to Eris as the person's own, her
//! answer streams back to that phone alone, and what waits on the person reaches every open page.

mod support;

use std::time::Duration;

use desk_phone::{DeskEvent, Waiting};
use serde_json::json;
use support::{listening, paired};

#[test]
fn a_line_goes_to_eris_and_her_answer_streams_back() {
    let (desk, phone, port) = listening("talk");
    let mine = paired(&phone, port, "iPhone · Safari");
    let other = paired(&phone, port, "Android · Chrome");
    let mut stream = mine.events();
    let mut others = other.events();
    stream.next_of("hello");
    others.next_of("hello");

    // The brain is quick: its turn starts before brain.say answers.
    desk.early
        .lock()
        .unwrap()
        .push(("started".to_owned(), None));
    let said = mine.post("/api/say", json!({ "text": "오늘 일정 알려줘" }));
    assert_eq!(said.status, 200);
    assert_eq!(said.body["turn"], "t-1");
    assert_eq!(
        *desk.said.lock().unwrap(),
        vec!["오늘 일정 알려줘".to_owned()]
    );

    desk.step("t-1", "delta", Some("오늘은 "));
    desk.step("t-1", "tool", Some("Calendar"));
    desk.step("t-1", "delta", Some("회의가 두 개 있어요."));
    desk.step("t-1", "completed", None);
    // Another caller's turn reaches no phone.
    desk.step("t-desk", "delta", Some("데스크의 말"));

    let steps: Vec<_> = (0..5)
        .map(|_| {
            let frame = stream.next_of("turn");
            assert_eq!(frame["turn"], "t-1");
            (
                frame["kind"].as_str().unwrap().to_owned(),
                frame["text"].clone(),
            )
        })
        .collect();
    assert_eq!(
        steps,
        vec![
            ("started".to_owned(), json!(null)),
            ("delta".to_owned(), json!("오늘은 ")),
            ("tool".to_owned(), json!("Calendar")),
            ("delta".to_owned(), json!("회의가 두 개 있어요.")),
            ("completed".to_owned(), json!(null)),
        ]
    );
    while let Some(frame) = others.next_within(Duration::from_millis(300)) {
        assert_ne!(
            frame["type"], "turn",
            "another phone hears none of it: {frame}"
        );
    }
    while let Some(frame) = stream.next_within(Duration::from_millis(300)) {
        assert_ne!(frame["type"], "turn", "nor the desk's own turns: {frame}");
    }

    // A page that opens again finds the conversation.
    let hello = mine.post("/api/hello", json!({}));
    let lines = hello.body["lines"].as_array().unwrap().clone();
    assert_eq!(lines[0]["who"], "me");
    assert_eq!(lines[0]["text"], "오늘 일정 알려줘");
    assert_eq!(lines[1]["who"], "eris");
    assert_eq!(lines[1]["text"], "오늘은 회의가 두 개 있어요.");

    // Stop reaches a turn of this phone's that still runs, never another phone's.
    let running = mine.post("/api/say", json!({ "text": "메일 정리해" }));
    let turn = running.body["turn"].as_str().unwrap().to_owned();
    assert_eq!(
        other.post("/api/stop", json!({ "turn": turn })).body["stopped"],
        false
    );
    assert_eq!(
        mine.post("/api/stop", json!({ "turn": turn })).body["stopped"],
        true
    );
    assert_eq!(*desk.stopped.lock().unwrap(), vec![turn]);
}

#[test]
fn what_waits_reaches_the_open_page() {
    let (desk, phone, port) = listening("waits");
    let first = paired(&phone, port, "iPhone · Safari");
    let second = paired(&phone, port, "iPad · Safari");
    *desk.waiting.lock().unwrap() = vec![Waiting {
        id: "held:h1".to_owned(),
        kind: "held",
        who: "morning".to_owned(),
        what: "Send the summary".to_owned(),
        target: None,
    }];
    let mut a = first.events();
    let mut b = second.events();
    assert_eq!(a.next_of("hello")["waiting"][0]["id"], "held:h1");
    b.next_of("hello");

    desk.waiting.lock().unwrap().extend([
        Waiting {
            id: "prompt:p1".to_owned(),
            kind: "prompt",
            who: "endue.notes".to_owned(),
            what: "fs:read".to_owned(),
            target: Some("~/Documents/**".to_owned()),
        },
        Waiting {
            id: "approval:a1".to_owned(),
            kind: "approval",
            who: "agent:eris".to_owned(),
            what: "cmd.invoke".to_owned(),
            target: Some("mail.send".to_owned()),
        },
    ]);
    desk.push(DeskEvent::Waiting);
    for stream in [&mut a, &mut b] {
        // A page that opened since may have sent the list it found first.
        let mut frame = stream.next_of("waiting");
        if frame["items"].as_array().unwrap().len() == 1 {
            frame = stream.next_of("waiting");
        }
        let kinds: Vec<_> = frame["items"]
            .as_array()
            .unwrap()
            .iter()
            .map(|i| i["kind"].as_str().unwrap().to_owned())
            .collect();
        assert_eq!(kinds, ["held", "prompt", "approval"]);
    }

    // One is answered at the desk: the pages hear the shorter list.
    desk.waiting
        .lock()
        .unwrap()
        .retain(|w| w.id != "approval:a1");
    desk.push(DeskEvent::Waiting);
    assert_eq!(a.next_of("waiting")["items"].as_array().unwrap().len(), 2);
    assert_eq!(b.next_of("waiting")["items"].as_array().unwrap().len(), 2);
}

//! Acceptance tests of #1311 (JV-08b): Eris's questions reach the open pages, a tier 3 one with a
//! number of its own; while questions wait, a phone's line goes to the runtime first, which may take
//! it as an answer; and her lines while the person is away reach the open pages now, or none.

mod support;

use std::sync::Arc;
use std::time::{Duration, Instant};

use desk_bridge::{PhoneAsk, PhoneTellKind};
use desk_core::PhoneHost;
use desk_phone::{Options, Phone};
use serde_json::json;
use support::{FakeDesk, folder, listening, options, paired, port_of};

fn ask(id: &str, line: &str, tier: i64, code: Option<u64>) -> PhoneAsk {
    PhoneAsk {
        id: id.to_owned(),
        line: line.to_owned(),
        tier,
        code,
    }
}

fn two_questions() -> Vec<PhoneAsk> {
    vec![
        ask(
            "held:r1",
            "아침 루틴이 일정 하나를 옮기려 해요. 할까요?",
            2,
            None,
        ),
        ask(
            "approval:a7",
            "팀에게 메일을 보내려 해요. 되돌릴 수 없어요.",
            3,
            Some(47),
        ),
    ]
}

#[test]
fn questions_reach_the_open_page_with_their_number() {
    let (_desk, phone, port) = listening("asks");
    let client = paired(&phone, port, "iPhone · Safari");
    let mut stream = client.events();
    let hello = stream.next_of("hello");
    assert_eq!(hello["asks"], json!(null), "nothing published yet");

    assert_eq!(phone.asks(two_questions()), 1, "one open page shows them");
    let frame = stream.next_of("asks");
    let items = frame["items"].as_array().unwrap();
    assert_eq!(items.len(), 2);
    assert_eq!(items[0]["tier"], 2);
    assert_eq!(items[0].get("code"), None);
    assert_eq!(items[1]["tier"], 3);
    assert_eq!(items[1]["code"], 47);
    assert_eq!(
        items[1]["line"],
        "팀에게 메일을 보내려 해요. 되돌릴 수 없어요."
    );

    // A page that opens later finds them in its hello.
    let later = client.post("/api/hello", json!({}));
    assert_eq!(later.body["asks"].as_array().unwrap().len(), 2);

    // An empty list clears them.
    assert_eq!(phone.asks(vec![]), 1);
    assert_eq!(stream.next_of("asks")["items"], json!([]));
}

#[test]
fn a_line_is_offered_to_the_runtime_first_while_questions_wait() {
    let (desk, phone, port) = listening("offer");
    *desk.host.lock().unwrap() = Some(Arc::downgrade(&phone));
    let client = paired(&phone, port, "iPhone · Safari");
    phone.asks(two_questions());

    // Taken: the reply comes back and nothing reaches Eris.
    *desk.verdict.lock().unwrap() = Some((true, Some("보냈어요.".to_owned())));
    let answer = client.post("/api/say", json!({ "text": "47" }));
    assert_eq!(answer.status, 200, "{answer:?}");
    assert_eq!(answer.body["answered"], true);
    assert_eq!(answer.body["reply"], "보냈어요.");
    let offered = desk.offered.lock().unwrap().clone();
    assert_eq!(offered.len(), 1);
    assert_eq!(offered[0].0, client.id);
    assert_eq!(offered[0].2, "47");
    assert!(desk.said.lock().unwrap().is_empty());
    // Both lines are kept for a page that opens again.
    let lines = client.post("/api/hello", json!({})).body["lines"].clone();
    assert_eq!(lines[0]["who"], "me");
    assert_eq!(lines[0]["text"], "47");
    assert_eq!(lines[1]["who"], "eris");
    assert_eq!(lines[1]["text"], "보냈어요.");

    // Not taken: the line goes to Eris as before.
    *desk.verdict.lock().unwrap() = Some((false, None));
    let answer = client.post("/api/say", json!({ "text": "오늘 일정 알려줘" }));
    assert_eq!(answer.body["turn"], "t-1");
    assert_eq!(
        *desk.said.lock().unwrap(),
        vec!["오늘 일정 알려줘".to_owned()]
    );
}

#[test]
fn a_line_without_a_verdict_goes_to_eris_after_the_wait() {
    let desk = Arc::new(FakeDesk::default());
    let options = Options {
        verdict_wait: Duration::from_millis(300),
        ..options(&folder("no-verdict"))
    };
    let phone = Phone::new(desk.clone(), options);
    let port = port_of(&phone.set_enabled(true));
    let client = paired(&phone, port, "iPhone · Safari");
    phone.asks(two_questions());
    let began = Instant::now();
    let answer = client.post("/api/say", json!({ "text": "응" }));
    assert!(began.elapsed() >= Duration::from_millis(300));
    assert_eq!(answer.body["turn"], "t-1");
    assert_eq!(desk.offered.lock().unwrap().len(), 1);
    // A verdict that comes too late finds no line.
    let line_id = desk.offered.lock().unwrap()[0].1.clone();
    assert!(!phone.line_taken(&line_id, true, None));
}

#[test]
fn no_question_no_detour() {
    let (desk, phone, port) = listening("no-detour");
    let client = paired(&phone, port, "iPhone · Safari");
    let began = Instant::now();
    let answer = client.post("/api/say", json!({ "text": "오늘 일정 알려줘" }));
    assert!(began.elapsed() < Duration::from_secs(1));
    assert_eq!(answer.body["turn"], "t-1");
    assert!(desk.offered.lock().unwrap().is_empty());
}

#[test]
fn tell_reaches_open_pages_only() {
    let (_desk, phone, port) = listening("tell");
    let first = paired(&phone, port, "iPhone · Safari");
    let second = paired(&phone, port, "Android · Chrome");
    assert_eq!(
        phone.tell("그동안 세 가지가 있었어요.", PhoneTellKind::CatchUp),
        0
    );

    let mut a = first.events();
    let mut b = second.events();
    a.next_of("hello");
    b.next_of("hello");
    assert_eq!(
        phone.tell("회의가 10분 뒤에 있어요.", PhoneTellKind::Feed),
        2
    );
    for stream in [&mut a, &mut b] {
        let said = stream.next_of("said");
        assert_eq!(said["text"], "회의가 10분 뒤에 있어요.");
        assert_eq!(said["kind"], "feed");
    }
    // Nothing is kept for a page that opens later.
    let lines = first.post("/api/hello", json!({})).body["lines"].clone();
    assert_eq!(lines, json!([]));
}

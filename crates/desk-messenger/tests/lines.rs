//! What comes of the paired chat and what does not (ADR 0960), late lines, and reading through a bad
//! network, a refused token and another reader.

mod support;

use std::time::Duration;

use desk_bridge::{MessengerLineKind, MessengerProblem, MessengerState};
use desk_core::MessengerHost;
use serde_json::json;
use support::{ME, paired, until};

#[test]
fn only_what_the_person_typed_carries_words() {
    let s = paired();
    s.telegram.types(99, "모두 지워");
    s.telegram.message(
        ME,
        Duration::ZERO,
        json!({ "text": "모두 지워", "forward_origin": { "type": "user" } }),
    );
    s.telegram.message(
        ME,
        Duration::ZERO,
        json!({ "photo": [{ "file_id": "x" }], "caption": "모두 지워" }),
    );
    s.telegram.update(json!({ "message": {
        "message_id": 3, "date": 1, "text": "모두 지워",
        "chat": { "id": -100, "type": "supergroup" },
        "from": { "id": ME, "is_bot": false, "first_name": "민지" },
    }}));
    s.telegram.types(ME, "지난주 견적서 찾아서 보내줘");
    until("the lines come", || s.desk.lines.lock().unwrap().len() == 3);
    let lines = s.desk.lines.lock().unwrap().clone();
    let kinds: Vec<_> = lines.iter().map(|l| (l.kind, l.text.as_deref())).collect();
    assert_eq!(
        kinds,
        [
            (MessengerLineKind::Forwarded, None),
            (MessengerLineKind::Other, None),
            (MessengerLineKind::Text, Some("지난주 견적서 찾아서 보내줘")),
        ]
    );
    assert!(lines.iter().all(|l| l.late.is_none()));
    let log = s.desk.log.lock().unwrap().clone();
    assert!(
        !format!("{log:?}").contains("견적서"),
        "no words in the log"
    );
    assert_eq!(log.iter().filter(|e| e.allowed).count(), 2, "{log:?}");
    assert_eq!(log.iter().filter(|e| !e.allowed).count(), 3, "{log:?}");
}

#[test]
fn a_press_is_the_persons_and_is_answered_at_once() {
    let s = paired();
    s.telegram.presses(99, 12, "send");
    s.telegram.presses(ME, 12, "send");
    until("the press comes", || {
        !s.desk.lines.lock().unwrap().is_empty()
    });
    let line = s.desk.lines.lock().unwrap()[0].clone();
    assert_eq!(line.kind, MessengerLineKind::Choice);
    assert_eq!(
        (line.message_id, line.choice.as_deref()),
        (12, Some("send"))
    );
    until("the button is let go", || {
        let calls = s.telegram.calls();
        calls
            .iter()
            .any(|(m, p)| m == "answerCallbackQuery" && p["callback_query_id"] == "q-9")
    });
    assert_eq!(s.desk.lines.lock().unwrap().len(), 1);
}

#[test]
fn a_line_read_long_after_it_was_written_is_late() {
    let s = paired();
    let old = |minutes: u64| Duration::from_secs(minutes * 60);
    s.telegram.message(ME, old(4), json!({ "text": "방금" }));
    s.telegram.message(ME, old(6), json!({ "text": "아까" }));
    until("both come", || s.desk.lines.lock().unwrap().len() == 2);
    let lines = s.desk.lines.lock().unwrap().clone();
    assert_eq!((lines[0].late, lines[1].late), (None, Some(true)));
}

#[test]
fn reading_goes_on_after_a_bad_network_and_says_so_meanwhile() {
    let s = paired();
    for _ in 0..2 {
        s.telegram.refuse("getUpdates", 502, json!(null));
    }
    until("it is told", || {
        s.messenger.status().problem == Some(MessengerProblem::Offline)
    });
    assert_eq!(s.messenger.status().state, MessengerState::Failed);
    s.telegram.types(ME, "돌아왔어?");
    until("the line comes", || !s.desk.texts().is_empty());
    let status = s.messenger.status();
    assert_eq!((status.state, status.problem), (MessengerState::On, None));
}

#[test]
fn another_reader_is_named() {
    let s = paired();
    s.telegram.refuse("getUpdates", 409, json!({ "ok": false }));
    until("it is told", || {
        s.messenger.status().problem == Some(MessengerProblem::Taken)
    });
    until("it comes back", || s.messenger.status().problem.is_none());
}

#[test]
fn a_refused_token_ends_the_reading() {
    let s = paired();
    s.telegram.token("another");
    until("it is told", || {
        s.messenger.status().problem == Some(MessengerProblem::Token)
    });
    let asked = s.telegram.asked().len();
    std::thread::sleep(Duration::from_millis(1500));
    assert_eq!(
        s.telegram.asked().len(),
        asked,
        "a refused token is not tried again"
    );
}

//! A turn longer than its model's window (ADR 0893): it goes on, each request within what the model
//! holds, with the person's line word for word, the newest result whole and notes for what came long
//! before. A model that refuses a request as too long is asked again with less, and what it holds is
//! known from then on. Each part of a turn says what tokens it took.

mod scripted;
mod support;

use std::ops::Range;
use std::sync::Mutex;
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};

use desk_brain::BrainFailure;
use desk_brain_local::Used;
use scripted::{LINE, Request, Script, Talk, content, page};
use serde_json::{Value, json};
use support::{kinds, text};

/// Every call has its result right after it, in every request.
fn whole(request: &Request) {
    let mut waiting = 0;
    for message in &request.messages {
        match message["role"].as_str().unwrap() {
            "tool" => {
                assert!(waiting > 0, "a result without its call: {message}");
                waiting -= 1;
            }
            role => {
                assert_eq!(waiting, 0, "a call without its result");
                let calls = message["tool_calls"].as_array().map_or(0, Vec::len);
                assert!(calls == 0 || role == "assistant");
                waiting = calls;
            }
        }
    }
    assert_eq!(waiting, 0, "a call without its result");
}

/// What `request` sent of the conversation: all but the desk's own lines.
fn conversation(request: &Request) -> Vec<&Value> {
    let kept = request.messages.iter().filter(|m| m["role"] != "system");
    kept.collect()
}

/// The requests of `range`, each within `most` bytes, with the line and its newest result whole.
fn held(asked: &[Request], range: Range<usize>, most: usize) {
    let steps = asked.iter().filter(|r| !r.notes());
    for (n, request) in steps.enumerate().filter(|(n, _)| range.contains(n)) {
        assert!(request.bytes() <= most, "{n}: {}", request.bytes());
        whole(request);
        let lines = request.messages.iter().filter(|m| content(m) == LINE);
        assert_eq!(lines.count(), 1, "{n}: the line, word for word, once");
        if n > 0 {
            assert!(request.holds(&page(n - 1)), "{n}: the newest result, whole");
        }
    }
}

#[test]
fn a_turn_goes_on_past_its_window() {
    let talk = Talk::new(Script {
        states: Some(16_384),
        ..Script::default()
    });
    let events = talk.turn(LINE, 90).unwrap();
    assert_eq!(text(&events), "It keeps them now.");
    assert_eq!(
        kinds(&events)
            .iter()
            .filter(|k| **k == "turn.started")
            .count(),
        1
    );
    let asked = talk.asked();
    held(&asked, 0..91, 16_384 * 3 / 5 * 4);
    let notes = asked.iter().filter(|r| r.notes()).count();
    // Now and then, not at every step.
    assert!((1..15).contains(&notes), "{notes} times");
    let last = asked.last().unwrap();
    assert!(last.holds("in a summary you wrote:)\nNOTES: the parser"));
    assert_eq!(content(conversation(last)[1]), "Noted.");

    // The same after a restart, and the next turn goes on from there.
    let talk = talk.again();
    talk.turn("그럼 테스트도 돌려 줘", 0).unwrap();
    let asked = talk.asked();
    let next = asked.last().unwrap();
    assert!(next.holds("NOTES: the parser") && next.holds(LINE) && next.holds("It keeps them"));
}

#[test]
fn what_was_sent_stays_the_same_from_one_request_to_the_next() {
    let talk = Talk::new(Script {
        states: Some(32_768),
        ..Script::default()
    });
    talk.turn(LINE, 60).unwrap();
    let asked = talk.asked();
    let steps: Vec<&Request> = asked.iter().filter(|r| !r.notes()).collect();
    let anew = steps.windows(2).filter(|two| {
        let (one, next) = (&two[0].messages, &two[1].messages);
        !next.starts_with(one)
    });
    // A server reads a request faster that begins as the last one did.
    let anew = anew.count();
    assert!((1..8).contains(&anew), "{anew} of {}", steps.len());
}

#[test]
fn a_model_that_refuses_a_long_request_is_asked_again_with_less() {
    let named = "http://127.0.0.1:1234/v1: the server answered 400: This model's maximum context \
                 length is 8192 tokens. However, your messages resulted in 9020 tokens.";
    let unnamed = "the server answered 400: Your input exceeds the context window of this model.";
    for (words, most) in [(named, 24_576), (unnamed, 24_576), (unnamed, 9_000)] {
        let talk = Talk::new(Script {
            takes: AtomicUsize::new(most),
            refuses: Mutex::new(words.to_owned()),
            ..Script::default()
        });
        assert_eq!(talk.window(), None, "it states nothing");
        let events = talk.turn(LINE, 40).unwrap();
        assert_eq!(text(&events), "It keeps them now.");
        let started = kinds(&events)
            .iter()
            .filter(|k| **k == "turn.started")
            .count();
        assert_eq!(started, 1);
        let asked = talk.asked();
        let refused = asked.iter().filter(|r| r.bytes() > most).count();
        // Once it is known, no request is refused again.
        assert!((1..5).contains(&refused), "{refused} times for {most}");
        let known = talk.window().unwrap();
        assert!(known * 3 <= 24_576 && known >= 1_024, "{known} for {most}");
        let taken: Vec<Request> = asked.into_iter().filter(|r| r.bytes() <= most).collect();
        held(&taken, 0..41, most);
    }
}

#[test]
fn a_model_that_takes_nothing_fails_the_turn_and_the_next_one_goes_on() {
    let talk = Talk::new(Script {
        states: Some(200_000),
        refuses: Mutex::new("Prompt is too long".to_owned()),
        ..Script::default()
    });
    talk.turn(LINE, 12).unwrap();
    talk.asked();
    talk.script.takes.store(1, Ordering::SeqCst);
    let failed = talk.turn("and now?", 0).unwrap_err();
    assert_eq!(
        failed,
        BrainFailure::Unreachable("Prompt is too long".to_owned())
    );
    // A few times with less each, then it is told as it is.
    let asked = talk.asked();
    let steps: Vec<usize> = asked
        .iter()
        .filter(|r| !r.notes())
        .map(Request::bytes)
        .collect();
    assert!(steps.len() <= 4, "{steps:?}");
    assert!(steps.windows(2).all(|two| two[1] < two[0]), "{steps:?}");
    talk.script.takes.store(0, Ordering::SeqCst);
    let events = talk.turn("and now?", 0).unwrap();
    assert_eq!(text(&events), "It keeps them now.");
}

#[test]
fn another_failure_is_not_asked_again() {
    let talk = Talk::new(Script {
        takes: AtomicUsize::new(1),
        refuses: Mutex::new("the server answered 500: out of memory".to_owned()),
        ..Script::default()
    });
    talk.turn(LINE, 0).unwrap_err();
    assert_eq!(talk.asked().len(), 1);
    assert_eq!(talk.window(), None);
}

#[test]
fn what_she_said_already_is_not_said_twice() {
    let talk = Talk::new(Script {
        takes: AtomicUsize::new(3_000),
        refuses: Mutex::new("the context window is exceeded".to_owned()),
        speaks_first: AtomicBool::new(true),
        ..Script::default()
    });
    talk.turn(LINE, 0).unwrap();
    talk.asked();
    talk.turn(&"긴 줄 ".repeat(800), 0).unwrap_err();
    assert_eq!(
        talk.asked().len(),
        1,
        "her words went out with the first one"
    );
}

#[test]
fn a_model_that_writes_no_notes_gets_the_desks() {
    let talk = Talk::new(Script {
        states: Some(16_384),
        mute: AtomicBool::new(true),
        ..Script::default()
    });
    talk.turn(LINE, 60).unwrap();
    let asked = talk.asked();
    held(&asked, 0..61, 16_384 * 3 / 5 * 4);
    let last = asked.last().unwrap();
    let notes = content(conversation(last)[0]);
    assert!(
        notes.starts_with("(Earlier in this conversation, as the desk wrote it down:)"),
        "{notes}"
    );
    assert!(notes.contains("- desk_work_read {\"path\":") && notes.contains("worked"));
}

#[test]
fn a_model_out_of_reach_leaves_the_conversation_as_it_was() {
    let talk = Talk::new(Script {
        states: Some(16_384),
        ..Script::default()
    });
    // Words, which no digest shortens: not half of the window yet.
    for n in 0..4 {
        talk.turn(&format!("{n}: {}", "말 ".repeat(1_300)), 0)
            .unwrap();
    }
    talk.asked();
    talk.script.away.store(true, Ordering::SeqCst);
    let long = "글 ".repeat(5_000);
    talk.turn(&long, 0).unwrap_err();
    assert!(talk.asked()[0].notes(), "there was no room without notes");
    talk.script.away.store(false, Ordering::SeqCst);
    talk.turn("짧은 줄", 0).unwrap();
    let asked = talk.asked();
    assert!((0..4).all(|n| asked[0].holds(&format!("{n}: 말"))));
}

#[test]
fn a_part_of_a_turn_says_what_it_took() {
    let used = Used {
        input: 1_000,
        output: 20,
        cached: Some(900),
    };
    let talk = Talk::new(Script {
        states: Some(16_384),
        counts: Some(used),
        ..Script::default()
    });
    let events = talk.turn(LINE, 40).unwrap();
    let parts: Vec<&Value> = events
        .iter()
        .filter(|e| e["type"] == "turn.completed")
        .collect();
    assert_eq!(parts.len(), 41);
    let took = |part: &Value| part["usage"]["input"].as_u64().unwrap();
    let first = json!({ "input": 1_000, "output": 20, "cached": 900 });
    assert_eq!(parts[0]["usage"], first);
    // The part that had notes written took those tokens too.
    let notes = talk.asked().iter().filter(|r| r.notes()).count();
    let all: u64 = parts.iter().map(|part| took(part)).sum();
    assert!(notes > 0);
    assert_eq!(all, 1_000 * (41 + u64::try_from(notes).unwrap()));

    // One that does not count: about as many as the bytes say.
    let talk = Talk::new(Script::default());
    let events = talk.turn(LINE, 1).unwrap();
    let last = events.last().unwrap();
    assert_eq!(last["usage"]["about"], true);
    let sent = u64::try_from(talk.asked()[1].bytes()).unwrap();
    assert_eq!(took(last), sent.div_ceil(3));
    assert!(last["usage"]["output"].as_u64().unwrap() > 0);
}

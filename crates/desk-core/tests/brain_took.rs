//! What the log says an answer of Eris's brain took (ADR 0972): the tokens it read, how many of them its
//! provider had kept, and the tokens it wrote, for each answer of a turn and never the words in it.

mod support;
mod work_desk;

use serde_json::{Map, Value, json};
use support::*;
use work_desk::*;

const LINE: &str = "내 프로젝트 읽어줘";

/// The lines on channel `brain` that tell tokens: their words and their fields.
fn told(desk: &Desk) -> Vec<(String, Map<String, Value>)> {
    grant(&desk.core, "desk", json!({ "permission": "log:read" }));
    let params =
        json!({ "channel": "brain", "count": 1000, "scope": { "permission": "log:read" } });
    let tail = call(&desk.core, "desk", "log.tail", params).unwrap();
    let entries = tail["entries"].as_array().unwrap().iter();
    entries
        .filter(|e| e["fields"]["input"].is_number())
        .map(|e| {
            let words = e["message"].as_str().unwrap().to_owned();
            (words, e["fields"].as_object().unwrap().clone())
        })
        .collect()
}

fn reading() -> Vec<Move> {
    vec![
        calls("desk_work_read", json!({ "path": "README.md" })),
        says("작은 앱이에요."),
    ]
}

#[test]
fn each_answer_of_a_turn_says_what_it_read_from_the_cache() {
    let desk = desk("took-cached");
    desk.give(APP, "read");
    *desk.brain.takes.lock().unwrap() = Some((2_900, 100));
    *desk.brain.cached.lock().unwrap() = Some(2_400);
    desk.say(LINE, reading());
    let told = told(&desk);
    // The answer that called and the one after its result.
    assert_eq!(told.len(), 2, "{told:?}");
    for (words, fields) in &told {
        assert!(
            words.ends_with("answer read 2900 tokens, 2400 of them from the cache, and wrote 100"),
            "{words}"
        );
        assert_eq!(fields["part"], "answer");
        assert_eq!(fields["cached"], 2_400);
        assert_eq!(fields["output"], 100);
        assert!(!words.contains(LINE) && !json!(fields).to_string().contains(LINE));
    }
    assert_eq!(told[0].1["turn"], told[1].1["turn"]);
}

#[test]
fn a_provider_that_says_nothing_of_a_cache_differs_from_one_that_found_nothing() {
    let desk = desk("took-uncached");
    *desk.brain.takes.lock().unwrap() = Some((40, 3));
    desk.say(LINE, vec![says("네.")]);
    *desk.brain.cached.lock().unwrap() = Some(0);
    desk.say(LINE, vec![says("네.")]);
    let told = told(&desk);
    assert_eq!(told.len(), 2, "{told:?}");
    assert!(told[0].0.ends_with("answer read 40 tokens and wrote 3"));
    assert!(!told[0].1.contains_key("cached"));
    assert!(told[1].0.contains("40 tokens, 0 of them from the cache,"));
    assert_eq!(told[1].1["cached"], 0);
}

#[test]
fn a_brain_that_counts_nothing_is_not_said_to_have_read_nothing() {
    let desk = desk("took-uncounted");
    desk.give(APP, "read");
    desk.say(LINE, reading());
    assert_eq!(told(&desk), Vec::new());
}

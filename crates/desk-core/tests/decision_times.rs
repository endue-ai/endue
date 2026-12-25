//! What the log says each call to the decision model took: every one, also one nobody waited for any more,
//! by the desk's count and by endue AI's own, and for how long none had run before. Never what was asked or
//! picked.

mod common;
mod quick_desk;
mod support;

use std::sync::Arc;
use std::time::{Duration, Instant};

use common::Echo;
use desk_core::Core;
use desk_intent::fake::FakeDecisions;
use desk_intent::{Decided, Decision, UNSERVED, Undecided};
use quick_desk::*;
use serde_json::{Value, json};
use support::*;

const LINE: &str = "kill the wifi for a bit";
const ASKED: &str = "the decision model was asked";
const READIED: &str = "the decision model was readied";

/// A sure answer that endue AI took `ms` for.
fn sure(ms: u64) -> Decision {
    let picked = Decision::picked(
        MODEL,
        &[("action", "system.wifi", 0.95), ("on", "off", 0.93)],
    );
    let Decision::Decided(decided) = picked else {
        panic!("picked is decided");
    };
    Decision::Decided(Decided { ms, ..decided })
}

fn undecided(reason: &str, ms: u64) -> Decision {
    Decision::Undecided(Undecided {
        decided: false,
        reason: reason.to_owned(),
        ms,
    })
}

/// The lines on channel `brain`.
fn brain_log(core: &Core) -> Vec<Value> {
    grant(core, "desk", json!({ "permission": "log:read" }));
    let params =
        json!({ "channel": "brain", "count": 1000, "scope": { "permission": "log:read" } });
    let tail = call(core, "desk", "log.tail", params).unwrap();
    tail["entries"].as_array().unwrap().clone()
}

/// The fields of the lines that say `message`, once there are `count` of them.
fn told(core: &Core, message: &str, count: usize) -> Vec<Value> {
    let until = Instant::now() + Duration::from_secs(5);
    loop {
        let lines = brain_log(core).into_iter();
        let told: Vec<Value> = lines
            .filter(|line| line["message"] == message)
            .map(|line| line["fields"].clone())
            .collect();
        if told.len() >= count || Instant::now() > until {
            assert_eq!(told.len(), count, "{message}: {told:?}");
            return told;
        }
        std::thread::sleep(Duration::from_millis(5));
    }
}

fn ms(fields: &Value, of: &str) -> u64 {
    fields[of]
        .as_u64()
        .unwrap_or_else(|| panic!("{of}: {fields}"))
}

#[test]
fn each_call_says_how_long_it_took_and_how_long_none_had_run() {
    let echo = Echo::start();
    let model = Arc::new(FakeDecisions::answering(sure(212)).after(Duration::from_millis(60)));
    let (core, deliveries) = desk("times-each", &echo, Some(model));
    assert!(say(&core, &deliveries, LINE, None).completed);
    std::thread::sleep(Duration::from_millis(80));
    assert!(say(&core, &deliveries, LINE, None).completed);
    let told = told(&core, ASKED, 2);
    for call in &told {
        assert_eq!(call["answer"], "decided");
        assert_eq!(ms(call, "modelMs"), 212, "endue AI's own count");
        assert!((60..600).contains(&ms(call, "ms")), "{call}");
    }
    assert!(
        told[0].get("quietMs").is_none(),
        "none ran before the first"
    );
    assert!(ms(&told[1], "quietMs") >= 80, "{}", told[1]);
    // What was asked and picked is nobody's to read there.
    let log = json!(brain_log(&core)).to_string();
    assert!(!log.contains(LINE) && !log.contains("system.wifi"), "{log}");
}

#[test]
fn an_answer_nobody_waited_for_any_more_says_so_too() {
    let echo = Echo::start();
    let slow = Duration::from_millis(900);
    let model = Arc::new(FakeDecisions::answering(sure(120)).after(slow));
    let (core, deliveries) = desk("times-late", &echo, Some(model));
    assert!(say(&core, &deliveries, LINE, None).invoked.is_empty());
    told(&core, "a line went to the brain: Late", 1);
    let late = told(&core, ASKED, 1);
    assert!(ms(&late[0], "ms") >= 900, "{}", late[0]);
    assert_eq!(
        ms(&late[0], "modelMs"),
        120,
        "the model was not the slow one"
    );
}

#[test]
fn no_decision_says_the_word_for_it() {
    let cases = [
        (undecided("timeout", 500), "timeout", Some(500)),
        (undecided("notice", 3), "notice", Some(3)),
        (undecided(UNSERVED, 0), "unserved", Some(0)),
    ];
    let echo = Echo::start();
    for (answer, word, model) in cases {
        let decisions = Arc::new(FakeDecisions::answering(answer));
        let (core, deliveries) = desk(&format!("times-{word}"), &echo, Some(decisions));
        say(&core, &deliveries, LINE, None);
        let told = told(&core, ASKED, 1);
        assert_eq!(told[0]["answer"], word);
        assert_eq!(told[0]["modelMs"].as_u64(), model);
    }
    let (core, deliveries) = desk(
        "times-failed",
        &echo,
        Some(Arc::new(FakeDecisions::failing())),
    );
    say(&core, &deliveries, LINE, None);
    let told = told(&core, ASKED, 1);
    assert_eq!(told[0]["answer"], "failed");
    assert!(told[0].get("modelMs").is_none(), "nobody counted");
}

#[test]
fn a_connection_opened_as_a_line_begins_says_how_long_that_took() {
    let echo = Echo::start();
    let model = Arc::new(FakeDecisions::answering(sure(90)));
    let (core, deliveries) = desk("times-readied", &echo, Some(model));
    call(&core, "desk", "brain.foresee", json!({})).unwrap();
    let readied = told(&core, READIED, 1);
    assert!(readied[0].get("answer").is_none() && readied[0].get("quietMs").is_none());
    assert!(ms(&readied[0], "ms") < 5_000);
    std::thread::sleep(Duration::from_millis(50));
    say(&core, &deliveries, LINE, None);
    let asked = told(&core, ASKED, 1);
    assert!(
        ms(&asked[0], "quietMs") >= 50,
        "the connection was quiet since"
    );
}

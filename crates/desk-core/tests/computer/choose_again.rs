//! Which control a step means in a window of more controls than one question takes (ADR 1007): where the
//! model is not sure of one it is asked once more, about the likeliest and what stands nearest to them, and
//! each answer is held to a limit of its own. Both are waited for no longer than one is.

use std::collections::BTreeMap;
use std::sync::Arc;
use std::time::{Duration, Instant};

use desk_core::Core;
use desk_intent::fake::FakeDecisions;
use desk_intent::{ControlThresholds, Decision, NONE, UNSERVED};
use serde_json::{Value, json};

use super::choose::{ERIS, MODEL, PAGE, desk_held_to, invoked, thresholds};
use super::fake::see;
use super::support::*;

const AROUND: &str = "The app in front is Google Chrome, its window “영상 모음”.";
const STEP: &str = "고양이 영상 열어 줘";

/// Held to 0.8 in a small window, and in a large one to 0.97 and then to 0.9.
fn limits() -> ControlThresholds {
    ControlThresholds {
        whole: thresholds(0.8),
        parts: thresholds(0.97),
        again: thresholds(0.9),
    }
}

/// An answer to the question `n` of a window: what it holds likely, the likeliest first.
fn answers(model: &str, parts: &[&[(&str, f64)]]) -> Decision {
    let answers = parts.iter().enumerate().map(|(part, likely)| {
        let (choice, sure) = likely[0];
        let likely: BTreeMap<&str, f64> = likely.iter().copied().collect();
        let answer = json!({ "choice": choice, "confidence": sure, "probabilities": likely });
        (format!("control_{}", part + 1), answer)
    });
    let answers: serde_json::Map<String, Value> = answers.collect();
    let decided = json!({ "decided": true, "model": model, "answers": answers });
    serde_json::from_value(decided).unwrap()
}

/// Not sure: the third part has one that is much like it.
fn unsure() -> Decision {
    let first: &[(&str, f64)] = &[("c010", 0.7), (NONE, 0.3)];
    answers(
        MODEL,
        &[first, &[(NONE, 0.99)], &[("c140", 0.4), (NONE, 0.6)]],
    )
}

/// What `STEP` of Eris's comes to in a window of `count` controls.
fn choose(core: &Core, count: usize) -> Value {
    let controls: Vec<String> = (1..=count).map(|n| format!("Link: 영상 {n}")).collect();
    let params = json!({ "step": STEP, "around": AROUND, "controls": controls,
        "invocationId": invoked(core, ERIS), "scope": see(None) });
    call(core, PAGE, "computer.choose", params).unwrap()
}

/// The fields of the log's lines on windows of `count` controls, the newest last.
fn logged(core: &Core, count: usize) -> Vec<Value> {
    let params =
        json!({ "channel": "brain", "count": 1000, "scope": { "permission": "log:read" } });
    let tail = call(core, "desk", "log.tail", params).unwrap();
    let entries = tail["entries"].as_array().unwrap().iter();
    let lines = entries.filter(|e| e["fields"]["controls"] == count);
    let lines: Vec<Value> = lines.cloned().collect();
    let said = json!(lines).to_string();
    for word in ["영상", "고양이", "Chrome", "Link", "c010"] {
        assert!(!said.contains(word), "{said}");
    }
    lines.iter().map(|line| line["fields"].clone()).collect()
}

fn desk(tag: &str, decisions: FakeDecisions) -> (Core, Arc<FakeDecisions>) {
    let decisions = Arc::new(decisions);
    (desk_held_to(tag, &decisions, false, limits()), decisions)
}

#[test]
fn an_unsure_answer_is_asked_about_once_more_among_the_likeliest() {
    let second = Decision::picked(MODEL, &[("control_1", "c010", 0.93)]);
    let (core, decisions) = desk(
        "again-sure",
        FakeDecisions::answering(unsure()).then(second),
    );
    assert_eq!(choose(&core, 153), json!({ "chosen": 9 }));
    let asked = decisions.asked();
    assert_eq!(asked.len(), 2);
    assert_eq!(
        (&asked[0].text, &asked[0].context),
        (&asked[1].text, &asked[1].context)
    );
    assert_eq!(asked[0].questions.len(), 3, "all of them first");
    assert_eq!(asked[1].questions.len(), 1);
    let criteria = &asked[1].questions["control_1"].criteria;
    assert_eq!(criteria.len(), 60 + 1, "and none of them");
    assert_eq!(criteria["c010"], "Link: 영상 10");
    assert_eq!(criteria["c140"], "Link: 영상 140");
    assert!(!criteria.contains_key("c080"), "it is near to neither");

    let line = logged(&core, 153).pop().expect("the pick is in the log");
    assert_eq!(
        (&line["sure"], &line["before"]),
        (&json!(0.93), &json!(0.7 * 0.6))
    );
    assert!(line["ms"].is_u64());
}

#[test]
fn a_sure_answer_is_taken_at_once() {
    let first = answers(MODEL, &[&[(NONE, 1.0)], &[("c070", 0.97), (NONE, 0.03)]]);
    let (core, decisions) = desk("again-not", FakeDecisions::answering(first));
    assert_eq!(choose(&core, 100), json!({ "chosen": 69 }));
    assert_eq!(decisions.asked().len(), 1);
    let line = logged(&core, 100).pop().unwrap();
    assert_eq!(line["sure"], 0.97);
    assert!(line.get("before").is_none(), "{line}");
}

#[test]
fn each_answer_is_held_to_its_own_limit() {
    let (core, decisions) = desk("again-limits", FakeDecisions::failing());
    let no = json!({ "why": "unsure" });
    let ways = [
        // As sure as the second has to be, and a little less.
        (
            Decision::picked(MODEL, &[("control_1", "c140", 0.9)]),
            json!({ "chosen": 139 }),
        ),
        (
            Decision::picked(MODEL, &[("control_1", "c140", 0.89)]),
            no.clone(),
        ),
        // Another version of the model has to be surer; none of them is none.
        (
            Decision::picked("provider/model-2", &[("control_1", "c140", 0.94)]),
            no.clone(),
        ),
        (
            Decision::picked("provider/model-2", &[("control_1", "c140", 0.95)]),
            json!({ "chosen": 139 }),
        ),
        (
            Decision::picked(MODEL, &[("control_1", NONE, 0.99)]),
            no.clone(),
        ),
    ];
    for (n, (second, comes)) in ways.into_iter().enumerate() {
        let decisions = Arc::new(FakeDecisions::answering(unsure()).then(second));
        let core = desk_held_to(&format!("again-limit-{n}"), &decisions, false, limits());
        assert_eq!(choose(&core, 153), comes, "{n}");
        assert_eq!(decisions.asked().len(), 2, "{n}");
    }
    // Sure enough for a small window is not for a large one, whose first answer has to be surer.
    decisions.set(Decision::picked(MODEL, &[("control_1", "c002", 0.8)]));
    assert_eq!(choose(&core, 60), json!({ "chosen": 1 }));
    assert_eq!(choose(&core, 61), no);
    assert_eq!(decisions.asked().len(), 1 + 2);
}

#[test]
fn where_a_second_question_would_tell_nothing_there_is_none() {
    let no = json!({ "why": "unsure" });
    // A window that one question holds: it would be the same one again.
    let small = answers(MODEL, &[&[("c010", 0.7), (NONE, 0.3)]]);
    let (core, decisions) = desk("again-small", FakeDecisions::answering(small));
    assert_eq!(choose(&core, 60), no);
    assert_eq!(decisions.asked().len(), 1);
    // No part holds any of its controls likely.
    let nothing = answers(MODEL, &[&[(NONE, 1.0), ("c004", 0.0)], &[(NONE, 0.995)]]);
    let (core, decisions) = desk("again-nothing", FakeDecisions::answering(nothing));
    assert_eq!(choose(&core, 100), no);
    assert_eq!(decisions.asked().len(), 1);
    assert_eq!(logged(&core, 100).pop().unwrap()["sure"], Value::Null);
    // The second question was not scored in the language.
    let decisions = Arc::new(FakeDecisions::answering(unsure()));
    let once = ControlThresholds {
        again: Default::default(),
        ..limits()
    };
    let core = desk_held_to("again-unscored", &decisions, false, once);
    assert_eq!(choose(&core, 153), no);
    assert_eq!(decisions.asked().len(), 1);
    // Nor large windows at all: they are not asked about, small ones are.
    let whole = ControlThresholds {
        whole: thresholds(0.7),
        ..Default::default()
    };
    let decisions = Arc::new(FakeDecisions::answering(unsure()));
    let core = desk_held_to("again-large-off", &decisions, false, whole);
    assert_eq!(choose(&core, 153), json!({ "why": "off" }));
    assert!(decisions.asked().is_empty());
}

#[test]
fn both_answers_are_waited_for_no_longer_than_one() {
    let second = Decision::picked(MODEL, &[("control_1", "c010", 0.99)]);
    let slow = FakeDecisions::answering(unsure()).then(second.clone());
    let (core, decisions) = desk("again-late", slow.after(Duration::from_millis(900)));
    let started = Instant::now();
    assert_eq!(choose(&core, 153), json!({ "why": "late" }));
    let took = started.elapsed();
    assert!(took >= Duration::from_millis(1_400), "{took:?}");
    assert!(
        took < Duration::from_millis(1_790),
        "not twice 0.9 s: {took:?}"
    );
    assert_eq!(decisions.asked().len(), 2);
    // How sure the first was is kept, so that the log tells which of the two was late.
    let line = logged(&core, 153).pop().unwrap();
    assert_eq!(line["sure"], 0.7 * 0.6);
    // Two answers that come within the wait are one pick.
    let quick = FakeDecisions::answering(unsure()).then(second);
    let (core, _) = desk("again-quick", quick.after(Duration::from_millis(300)));
    assert_eq!(choose(&core, 153), json!({ "chosen": 9 }));
}

#[test]
fn a_relay_that_answers_only_once_leaves_the_step_to_her_brain() {
    let no = Decision::undecided("timeout");
    let (core, _) = desk(
        "again-undecided",
        FakeDecisions::answering(unsure()).then(no),
    );
    assert_eq!(choose(&core, 153), json!({ "why": "late" }));
    // What the second answer says of the relay holds for the steps after it.
    let gone = Decision::undecided(UNSERVED);
    let (core, decisions) = desk("again-gone", FakeDecisions::answering(unsure()).then(gone));
    assert_eq!(choose(&core, 153), json!({ "why": "late" }));
    assert_eq!(choose(&core, 153), json!({ "why": "off" }));
    assert_eq!(decisions.asked().len(), 2);
}

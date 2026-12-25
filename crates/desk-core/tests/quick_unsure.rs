//! Acceptance tests of ADR 0876: a line the desk's own ear heard with a word the recogniser was
//! unsure of runs nothing without the brain, and the brain hears which words, to ask back before it
//! changes anything for them. A line heard sure, and a typed line, take the quick path as before.
//! The desk's log keeps how sure each spoken line's least sure word was, never the words.

mod common;
mod quick_desk;
mod support;

use std::sync::Arc;

use common::Echo;
use desk_core::Core;
use desk_sys::speech::fake::FakeRecogniser;
use quick_desk::*;
use serde_json::{Value, json};
use support::*;

const UNSURE_FACT: &str = "desk.heard-unsure";

fn speech(line: &str, sure: &[(&str, f32)]) -> Arc<FakeRecogniser> {
    Arc::new(
        FakeRecogniser::new()
            .with_script(&[(3, line)])
            .with_sure(sure),
    )
}

/// The brain channel's entries about spoken lines.
fn heard_log(core: &Core) -> Vec<Value> {
    grant(core, "desk", json!({ "permission": "log:read" }));
    let params = json!({ "channel": "brain", "count": 1000,
        "scope": { "permission": "log:read" } });
    let tail = call(core, "desk", "log.tail", params).unwrap();
    let entries = tail["entries"].as_array().unwrap().clone();
    entries
        .into_iter()
        .filter(|e| e["fields"]["leastSure"].is_number())
        .collect()
}

#[test]
fn a_spoken_line_with_an_unsure_word_goes_to_the_brain_which_hears_the_word() {
    let echo = Echo::start();
    let sure = [("sound", 0.93), ("off", 0.21)];
    let (core, deliveries, ear) = desk_heard("quick-unsure", &echo, speech("sound off", &sure));

    hear_line(&core, &deliveries, &ear, "en", 6);
    let turn = say(&core, &deliveries, "sound off", None);
    went_to_brain(&turn, "sound off");
    let facts = ear.brain.last_facts();
    let told = facts.iter().find(|(id, _)| id == UNSURE_FACT);
    let (_, text) = told.expect("the brain hears the unsure words");
    assert!(text.contains("\"off\""), "{text}");
    assert!(
        !text.contains("\"sound\""),
        "a sure word is not named: {text}"
    );

    let log = heard_log(&core);
    assert_eq!(log.len(), 1, "{log:?}");
    assert_eq!(log[0]["fields"]["leastSure"], 0.21);
    assert_eq!(log[0]["fields"]["unsureWords"], 1);
    let text = serde_json::to_string(&log).unwrap();
    assert!(!text.contains("sound") && !text.contains("\"off"), "{text}");
}

#[test]
fn a_spoken_line_heard_sure_takes_the_quick_path() {
    let echo = Echo::start();
    let sure = [("소리", 0.88), ("꺼", 0.74)];
    let (core, deliveries, ear) = desk_heard("quick-sure", &echo, speech("소리 꺼", &sure));

    hear_line(&core, &deliveries, &ear, "ko", 6);
    let turn = say(&core, &deliveries, "소리 꺼", None);
    assert!(turn.completed, "{turn:?}");
    assert_eq!(
        turn.invoked,
        vec![(format!("{SYSTEM}.mute"), json!({ "muted": true }))]
    );
    assert!(ear.brain.turns.lock().unwrap().is_empty(), "no brain turn");
    let log = heard_log(&core);
    assert_eq!(log.len(), 1, "{log:?}");
    assert_eq!(log[0]["fields"]["leastSure"], 0.74);
    assert_eq!(log[0]["fields"]["unsureWords"], 0);
}

#[test]
fn a_typed_line_and_a_line_said_again_are_judged_alone() {
    let echo = Echo::start();
    let sure = [("sound", 0.3), ("off", 0.2)];
    let (core, deliveries, ear) =
        desk_heard("quick-unsure-again", &echo, speech("sound off", &sure));

    // Typed: no final ends with it, so it runs as before.
    let typed = say(&core, &deliveries, "sound off", None);
    assert_eq!(typed.invoked.len(), 1, "{typed:?}");

    // Said with unsure words: the brain, once; typed right after, it runs again.
    hear_line(&core, &deliveries, &ear, "en", 6);
    went_to_brain(&say(&core, &deliveries, "sound off", None), "sound off");
    let again = say(&core, &deliveries, "sound off", None);
    assert_eq!(again.invoked.len(), 1, "the final was taken: {again:?}");
    assert_eq!(heard_log(&core).len(), 1);
}

#[test]
fn her_words_cut_off_the_front_do_not_count() {
    // The cut-in ear heard the end of her answer before the person (ADR 0610): the runtime sends
    // the person's part alone, and only its words are judged.
    let echo = Echo::start();
    let sure = [
        ("I", 0.1),
        ("muted", 0.2),
        ("lock", 0.9),
        ("the", 0.91),
        ("screen", 0.95),
    ];
    let (core, deliveries, ear) = desk_heard(
        "quick-unsure-tail",
        &echo,
        speech("I muted lock the screen", &sure),
    );

    hear_line(&core, &deliveries, &ear, "en", 6);
    let turn = say(&core, &deliveries, "Lock the screen.", None);
    assert_eq!(
        turn.invoked,
        vec![(format!("{SYSTEM}.lock"), json!({}))],
        "{turn:?}"
    );
}

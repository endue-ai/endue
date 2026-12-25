//! Eris ends a request with her last act (ADR 0991): the words she gives with the steps are said as soon
//! as what they did stands, with one answer of her brain and no check. In doubt they are not, her brain is
//! told so, and the turn goes on as ever. Only a brain that is asked for them is offered it, for a line of
//! the person.

mod closing_desk;
mod common;
mod fan_brain;
mod support;

use std::time::Duration;

use closing_desk::*;
use common::Echo;
use desk_brain::Closes;
use fan_brain::*;
use serde_json::json;
use support::*;

/// A brain that gives them with its last act.
const ACTS: Closes = Closes::WithActs;

#[test]
fn one_answer_ends_a_request() {
    let echo = Echo::start();
    let brain = fan_that(&echo, vec![vec![steps(SAVED)]], ACTS, Ends::With);
    let desk = core_on(brain.clone(), &home("closing-one"));
    let turn = play(&desk, &stands);
    assert_eq!(turn.heard, ["did", &format!("says {SAVED}"), "ends"]);
    assert_eq!(answers(&brain), 1);
    // The command took the steps alone, and the brain keeps its result with the words.
    let command = "endue.computer.steps".to_owned();
    assert_eq!(
        turn.invoked,
        [(command, json!({ "steps": [{ "press": "저장" }] }))]
    );
    let ended = brain.ended.lock().unwrap();
    assert_eq!(*ended, [("call1".to_owned(), came(true), SAVED.to_owned())]);
    // The steps and her check take the words, and nothing else does.
    let asked = brain.asked.lock().unwrap();
    let tools = asked[0].tools.as_deref().unwrap();
    let takes = |tool: &&desk_brain::ToolDefinition| tool.schema["properties"].get(WORDS).is_some();
    let taking: Vec<&str> = tools
        .iter()
        .filter(takes)
        .map(|t| t.name.as_str())
        .collect();
    assert_eq!(taking, [STEPS, CHECK]);
}

#[test]
fn where_it_does_not_stand_she_goes_on_as_ever() {
    let echo = Echo::start();
    for (tag, outcome) in [
        ("doubt", Ok(came(false))),
        ("failed", Err("it is greyed out")),
    ] {
        let brain = fan_that(&echo, vec![vec![steps(SAVED)]], ACTS, Ends::With);
        let desk = core_on(brain.clone(), &home(&format!("closing-{tag}")));
        let turn = play(&desk, &|_, _| outcome.clone());
        assert!(!turn.words().contains(SAVED), "{tag}: {:?}", turn.heard);
        assert!(brain.ended.lock().unwrap().is_empty(), "{tag}");
        let results = brain.results.lock().unwrap();
        let note = results[0].1[WORDS].as_str().unwrap();
        assert!(note.starts_with("not said"), "{tag}: {note}");
        // Its own words after the act wait for its check, as they always did (ADR 0671).
        assert_eq!(asked_to_check(&brain), 1, "{tag}");
    }
}

#[test]
fn a_brain_that_does_not_end_turns_is_not_asked_for_her_words() {
    let echo = Echo::start();
    for (tag, closes, ends) in [
        ("never", Closes::Never, Ends::With),
        ("check", Closes::WithCheck, Ends::With),
        ("not", ACTS, Ends::Not),
    ] {
        let brain = fan_that(&echo, vec![vec![steps(SAVED)]], closes, ends);
        let desk = core_on(brain.clone(), &home(&format!("closing-{tag}")));
        let turn = play(&desk, &stands);
        assert!(!turn.words().contains(SAVED), "{tag}: {:?}", turn.heard);
        assert_eq!(
            turn.invoked[0].1,
            json!({ "steps": [{ "press": "저장" }] }),
            "{tag}"
        );
        let results = brain.results.lock().unwrap();
        assert!(
            results[0].1[WORDS]
                .as_str()
                .unwrap()
                .starts_with("not said"),
            "{tag}"
        );
        let asked = brain.asked.lock().unwrap();
        let steps = asked[0]
            .tools
            .iter()
            .flatten()
            .find(|t| t.name == STEPS)
            .unwrap();
        assert_eq!(
            steps.schema["properties"].get(WORDS).is_some(),
            closes == ACTS,
            "{tag}"
        );
    }
}

#[test]
fn acts_of_one_answer_end_it_together_or_not_at_all() {
    let echo = Echo::start();
    let script = || vec![vec![click(), steps(SAVED)]];
    let brain = fan_that(&echo, script(), ACTS, Ends::With);
    let desk = core_on(brain.clone(), &home("closing-two"));
    let turn = play(&desk, &|id, _| {
        let click = json!({ "summary": "click", "outcome": "changed" });
        Ok(if id.ends_with("click") {
            click
        } else {
            came(true)
        })
    });
    assert_eq!(turn.words(), SAVED);
    // The result of the first went back with no answer to wait for, and the second ended the turn.
    assert_eq!(brain.results.lock().unwrap().len(), 1);
    assert_eq!(brain.ended.lock().unwrap()[0].0, "call2");
    // The act before failed: the steps do not run, and their words are not said (ADR 0899).
    let brain = fan_that(&echo, script(), ACTS, Ends::With);
    let desk = core_on(brain.clone(), &home("closing-held"));
    let turn = play(&desk, &|id, _| {
        if id.ends_with("click") {
            Err("nothing there")
        } else {
            Ok(came(true))
        }
    });
    assert!(
        turn.invoked.iter().all(|(id, _)| !id.ends_with("steps")),
        "{:?}",
        turn.invoked
    );
    assert!(!turn.words().contains(SAVED));
    assert!(brain.ended.lock().unwrap().is_empty());
}

#[test]
fn a_later_answer_of_the_turn_ends_it_too() {
    let echo = Echo::start();
    let look = ("endue_computer_look", json!({}));
    let brain = fan_that(
        &echo,
        vec![vec![look], vec![steps(SAVED)]],
        ACTS,
        Ends::With,
    );
    let desk = core_on(brain.clone(), &home("closing-later"));
    let turn = play(&desk, &stands);
    assert_eq!(turn.words(), SAVED);
    assert_eq!(
        answers(&brain),
        2,
        "the look, then the steps with the words"
    );
}

#[test]
fn a_lease_that_ran_out_meanwhile_is_taken_again() {
    let echo = Echo::start();
    let brain = fan_that(&echo, vec![vec![steps(SAVED)]], ACTS, Ends::Again);
    let desk = core_on(brain.clone(), &home("closing-lease"));
    let turn = play(&desk, &stands);
    assert_eq!(turn.words(), SAVED);
    assert_eq!(turn.invoked.len(), 1, "what was done is not done again");
    assert_eq!(brain.ended.lock().unwrap().len(), 2);
    assert_eq!(answers(&brain), 1);
}

#[test]
fn a_brain_that_cannot_keep_them_fails_the_turn_as_with_a_result() {
    let echo = Echo::start();
    let brain = fan_that(&echo, vec![vec![steps(SAVED)]], ACTS, Ends::Refuses);
    let desk = core_on(brain.clone(), &home("closing-refused"));
    let turn = play(&desk, &stands);
    assert_eq!(turn.heard.last().unwrap(), "fails", "{:?}", turn.heard);
    assert!(!turn.words().contains(SAVED));
}

#[test]
fn a_line_that_is_no_persons_is_not_offered_it() {
    let echo = Echo::start();
    let look = ("endue_computer_look", json!({}));
    let brain = fan_that(&echo, vec![vec![look]], ACTS, Ends::With);
    let (core, deliveries) = core_on(brain.clone(), &home("closing-agent"));
    grant(&core, "agent:ci", json!({ "permission": "brain:converse" }));
    let params = json!({ "text": LINE, "scope": { "permission": "brain:converse" } });
    call(&core, "agent:ci", "brain.run", params).unwrap();
    let until = std::time::Instant::now() + Duration::from_secs(10);
    while brain.asked.lock().unwrap().is_empty() {
        assert!(std::time::Instant::now() < until, "the brain was asked");
        let _ = deliveries.recv_timeout(Duration::from_millis(20));
    }
    let asked = brain.asked.lock().unwrap();
    let tools = asked[0].tools.iter().flatten();
    for tool in tools {
        assert!(
            tool.schema["properties"].get(WORDS).is_none(),
            "{}",
            tool.name
        );
    }
}

#[test]
fn a_stop_while_she_acts_says_nothing_more() {
    let echo = Echo::start();
    let brain = fan_that(&echo, vec![vec![steps(SAVED)]], ACTS, Ends::With);
    let desk = core_on(brain.clone(), &home("closing-stop"));
    let core = &desk.0;
    let scope = json!({ "permission": "brain:converse" });
    let said = json!({ "text": LINE, "scope": scope });
    let said = call(core, "desk", "brain.say", said).unwrap();
    let turn = until_over((core, &desk.1), &said, &|_, _| {
        let stop = json!({ "turnId": said["turnId"], "scope": scope });
        call(core, "desk", "brain.stop", stop).unwrap();
        Ok(came(true))
    });
    assert!(!turn.words().contains(SAVED), "{:?}", turn.heard);
    assert!(brain.ended.lock().unwrap().is_empty());
}

//! Eris ends a request with her check of it (ADR 0993): what she did tells her so, and the words she gives
//! with the check are said when it finds no part missing, with no further answer of her brain. A part
//! missing is hers to do first. Where the words are not said she is told, and the turn goes on as ever.

mod closing_desk;
mod common;
mod fan_brain;
mod support;

use std::sync::Arc;
use std::time::{Duration, Instant};

use closing_desk::*;
use common::Echo;
use desk_brain::Closes;
use desk_core::CHECK_COMMAND;
use fan_brain::*;
use serde_json::{Value, json};
use support::*;

/// What tells her that the check ends the request.
const LEAD: &str = "whenDone";

/// A brain that gives its last words with its check.
fn checking(echo: &Echo, script: Vec<Calls>) -> Arc<Fan> {
    fan_that(echo, script, Closes::WithCheck, Ends::With)
}

/// What the brain read with the result of call `at`, the first being 0.
fn read(brain: &Fan, at: usize) -> Value {
    brain.results.lock().unwrap()[at].1.clone()
}

/// What the check was called with, each time.
fn checks(turn: &Turn) -> Vec<&Value> {
    let checks = turn.invoked.iter().filter(|(id, _)| id == CHECK_COMMAND);
    checks.map(|(_, args)| args).collect()
}

#[test]
fn the_check_ends_a_request_with_the_words_that_came_with_it() {
    let echo = Echo::start();
    let brain = checking(&echo, vec![vec![click()], vec![check("met", SAVED)]]);
    let desk = core_on(brain.clone(), &home("check-one"));
    let turn = play(&desk, &stands);
    assert_eq!(turn.heard, ["did", "did", &format!("says {SAVED}"), "ends"]);
    // The act and the check: no words that wait for a check, and none after it.
    assert_eq!((answers(&brain), asked_to_check(&brain)), (2, 0));
    // With what she did she reads how the request ends.
    let told = read(&brain, 0);
    assert_eq!(told["outcome"], "changed");
    let lead = told[LEAD].as_str().unwrap();
    assert!(lead.contains(CHECK) && lead.contains(WORDS), "{lead}");
    // The runtime gets the parts alone, and the brain keeps what the check answered with the words.
    let parts = json!({ "parts": [{ "part": LINE, "state": "met" }] });
    assert_eq!(checks(&turn), [&parts]);
    let ended = brain.ended.lock().unwrap();
    let kept = ("call2".to_owned(), checked(&parts), SAVED.to_owned());
    assert_eq!(*ended, [kept]);
}

#[test]
fn a_part_missing_is_done_before_she_answers() {
    let echo = Echo::start();
    let (early, goes_on) = ("회의록을 저장하고 보냈어요.", "마저 저장할게요.");
    let script = vec![
        vec![click()],
        vec![check("missing", early)],
        vec![(SAYS, json!(goes_on)), click()],
        vec![check("fixed", SAVED)],
    ];
    let brain = checking(&echo, script);
    let desk = core_on(brain.clone(), &home("check-missing"));
    let turn = play(&desk, &stands);
    // What she says after her first check is heard as she says it, and her answer stands apart from it.
    let said = [goes_on.to_owned(), format!(" {SAVED}")].map(|words| format!("says {words}"));
    let heard = ["did", "did", &said[0], "did", "did", &said[1], "ends"];
    assert_eq!(turn.heard, heard);
    assert_eq!((answers(&brain), asked_to_check(&brain)), (4, 0));
    // She reads that her words were not said beside which part is missing, and what to do.
    let told = read(&brain, 1);
    assert_eq!(told["missing"], json!([LINE]));
    assert!(told["say"].as_str().unwrap().starts_with("Fix a missing"));
    assert!(told[WORDS].as_str().unwrap().starts_with("not said"));
}

#[test]
fn what_could_not_be_done_is_told_with_the_next_check() {
    let echo = Echo::start();
    let after = "저장은 못 했어요. 버튼이 꺼져 있어요.";
    let script = vec![
        vec![click()],
        vec![check("missing", SAVED)],
        vec![check("missing", after)],
    ];
    let brain = checking(&echo, script);
    let desk = core_on(brain.clone(), &home("check-gap"));
    let turn = play(&desk, &stands);
    assert_eq!(turn.words(), after, "{:?}", turn.heard);
    assert_eq!(answers(&brain), 3);
}

#[test]
fn words_that_waited_for_her_check_give_way_to_the_ones_that_come_with_it() {
    let echo = Echo::start();
    // She answered without checking, and is asked to: the first words are never said.
    let script = vec![
        vec![click()],
        vec![(SAYS, json!("다 했어요."))],
        vec![check("met", SAVED)],
    ];
    let brain = checking(&echo, script);
    let desk = core_on(brain.clone(), &home("check-asked"));
    let turn = play(&desk, &stands);
    assert_eq!(turn.words(), SAVED, "{:?}", turn.heard);
    assert_eq!((answers(&brain), asked_to_check(&brain)), (3, 1));
    // Words beside the check go too, and stay where the check's own are not said.
    let beside = || (SAYS, json!("확인해 볼게요."));
    for (state, words) in [("met", SAVED), ("missing", "확인해 볼게요.All done.")] {
        let script = vec![vec![click()], vec![beside(), check(state, SAVED)]];
        let brain = checking(&echo, script);
        let desk = core_on(brain.clone(), &home("check-beside"));
        let turn = play(&desk, &stands);
        assert_eq!(turn.words(), words, "{state}: {:?}", turn.heard);
        assert_eq!(asked_to_check(&brain), 0, "{state}");
    }
}

#[test]
fn a_check_that_bears_nothing_out_leaves_the_turn_as_it_ever_was() {
    let echo = Echo::start();
    // Beside another call, she has not read what that did.
    let beside = vec![vec![click(), check("met", SAVED)]];
    // It fails, or was given no part.
    let alone = || vec![vec![click()], vec![check("met", SAVED)]];
    let empty = (CHECK, json!({ "parts": [], WORDS: SAVED }));
    let none = vec![vec![click()], vec![empty]];
    for (tag, script, fails) in [
        ("beside", beside, false),
        ("fails", alone(), true),
        ("empty", none, false),
    ] {
        let brain = checking(&echo, script);
        let desk = core_on(brain.clone(), &home(&format!("check-{tag}")));
        let turn = play(&desk, &|id, args| match id {
            CHECK_COMMAND if fails => Err("the desk is busy"),
            _ => stands(id, args),
        });
        assert_eq!(turn.words(), "All done.", "{tag}: {:?}", turn.heard);
        assert!(brain.ended.lock().unwrap().is_empty(), "{tag}");
        let told = read(&brain, 1);
        assert!(
            told[WORDS].as_str().unwrap().starts_with("not said"),
            "{tag}: {told}"
        );
        assert_eq!(asked_to_check(&brain), 0, "{tag}: she did check");
    }
}

#[test]
fn how_it_ends_goes_once_with_each_answer_that_changed_something() {
    let echo = Echo::start();
    let look = || ("endue_computer_look", json!({}));
    let script = vec![
        vec![look()],
        vec![click(), look()],
        vec![look()],
        vec![("endue_computer_click", json!({ "n": 9 }))],
        vec![look()],
        vec![click()],
        vec![check("met", Value::Null)],
        vec![click()],
    ];
    let brain = checking(&echo, script);
    let desk = core_on(brain.clone(), &home("check-told"));
    let turn = play(&desk, &|id, args| match args["n"].as_u64() {
        Some(9) => Err("nothing there"),
        _ => stands(id, args),
    });
    assert_eq!(turn.words(), "All done.");
    let results = brain.results.lock().unwrap();
    let told: Vec<bool> = (results.iter().map(|(_, out)| out.get(LEAD).is_some())).collect();
    // Nothing yet; the act's answer once it is whole, whatever came last in it; not again with a look;
    // nor with an act that failed; the next act; and nothing once she checked.
    let expected = [false, false, true, false, false, false, true, false, false];
    assert_eq!(told, expected, "{results:#?}");
}

#[test]
fn an_answer_that_is_no_object_is_told_so_under_it() {
    let echo = Echo::start();
    let long = "가나다 ".repeat(20_000);
    for (tag, answer) in [
        ("text", json!("saved")),
        ("list", json!([1, 2])),
        ("cut", json!({ "text": long })),
    ] {
        let brain = checking(&echo, vec![vec![click()], vec![check("met", SAVED)]]);
        let desk = core_on(brain.clone(), &home(&format!("check-{tag}")));
        let turn = play(&desk, &|id, args| match id {
            CHECK_COMMAND => stands(id, args),
            _ => Ok(answer.clone()),
        });
        assert_eq!(turn.words(), SAVED, "{tag}");
        let told = read(&brain, 0);
        let told = told.as_str().unwrap_or_else(|| panic!("{tag}: {told}"));
        let (answer, lead) = told.rsplit_once("\n\n").unwrap();
        assert!(!answer.is_empty(), "{tag}");
        let whole = lead.starts_with("[When the request is done, call desk_eris_check");
        assert!(whole && lead.ends_with("thenSay.]"), "{tag}: {lead}");
    }
}

#[test]
fn a_brain_that_is_not_asked_for_them_is_told_nothing() {
    let echo = Echo::start();
    let script = || vec![vec![click()], vec![check("met", SAVED)]];
    for (tag, closes, ends) in [
        ("never", Closes::Never, Ends::With),
        ("not", Closes::WithCheck, Ends::Not),
    ] {
        let brain = fan_that(&echo, script(), closes, ends);
        let desk = core_on(brain.clone(), &home(&format!("check-{tag}")));
        let turn = play(&desk, &stands);
        // Its words after the check are the ones the person gets, as ever.
        assert_eq!(turn.words(), "All done.", "{tag}: {:?}", turn.heard);
        let offered = closes == Closes::WithCheck;
        assert_eq!(read(&brain, 0).get(LEAD).is_some(), offered, "{tag}");
        let told = read(&brain, 1);
        assert!(told[WORDS].as_str().unwrap().starts_with("not said"));
        let asked = brain.asked.lock().unwrap();
        let mut tools = asked[0].tools.iter().flatten();
        let check = tools.find(|tool| tool.name == CHECK).unwrap();
        let takes = check.schema["properties"].get(WORDS).is_some();
        assert_eq!(takes, offered, "{tag}");
        let parts = json!({ "parts": [{ "part": LINE, "state": "met" }] });
        assert_eq!(checks(&turn), [&parts], "{tag}");
    }
}

#[test]
fn a_lease_that_ran_out_while_she_checked_is_taken_again() {
    let echo = Echo::start();
    let script = vec![vec![click()], vec![check("met", SAVED)]];
    let brain = fan_that(&echo, script, Closes::WithCheck, Ends::Again);
    let desk = core_on(brain.clone(), &home("check-lease"));
    let turn = play(&desk, &stands);
    assert_eq!(turn.words(), SAVED);
    assert_eq!(turn.invoked.len(), 2, "nothing is done again");
    assert_eq!(brain.ended.lock().unwrap().len(), 2);
}

#[test]
fn a_stop_while_she_checks_says_nothing_more() {
    let echo = Echo::start();
    let brain = checking(&echo, vec![vec![click()], vec![check("met", SAVED)]]);
    let desk = core_on(brain.clone(), &home("check-stop"));
    let core = &desk.0;
    let scope = json!({ "permission": "brain:converse" });
    let said = json!({ "text": LINE, "scope": scope });
    let said = call(core, "desk", "brain.say", said).unwrap();
    let turn = until_over((core, &desk.1), &said, &|id, args| {
        if id == CHECK_COMMAND {
            let stop = json!({ "turnId": said["turnId"], "scope": scope });
            call(core, "desk", "brain.stop", stop).unwrap();
        }
        stands(id, args)
    });
    assert!(!turn.words().contains(SAVED), "{:?}", turn.heard);
    assert!(brain.ended.lock().unwrap().is_empty());
}

#[test]
fn with_the_check_off_or_a_line_that_is_no_persons_nothing_is_told() {
    let echo = Echo::start();
    let brain = checking(&echo, vec![vec![click()]]);
    let desk = core_on(brain.clone(), &home("check-off"));
    let off = json!({ "key": "eris.check", "value": false });
    call(&desk.0, "desk", "settings.set", off).unwrap();
    let turn = play(&desk, &stands);
    assert_eq!(turn.words(), "All done.");
    assert_eq!(read(&brain, 0), came(true));

    let brain = checking(&echo, vec![vec![("endue_computer_look", json!({}))]]);
    let (core, deliveries) = core_on(brain.clone(), &home("check-agent"));
    grant(&core, "agent:ci", json!({ "permission": "brain:converse" }));
    let params = json!({ "text": LINE, "scope": { "permission": "brain:converse" } });
    call(&core, "agent:ci", "brain.run", params).unwrap();
    let until = Instant::now() + Duration::from_secs(10);
    while brain.asked.lock().unwrap().is_empty() {
        assert!(Instant::now() < until, "the brain was asked");
        let _ = deliveries.recv_timeout(Duration::from_millis(20));
    }
    let asked = brain.asked.lock().unwrap();
    let taking = |tool: &desk_brain::ToolDefinition| tool.schema["properties"].get(WORDS).is_some();
    assert!(!asked[0].tools.iter().flatten().any(taking));
}

#[test]
fn the_check_answers_here_as_the_runtime_does() {
    let runtime = include_str!("../../../packages/runtime/src/eris/check.ts");
    for says in CHECK_SAYS {
        assert!(runtime.contains(says), "{says}");
    }
}

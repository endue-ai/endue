//! Eris checks a task before she says it is done (ADR 0671), on the errands' desks and scripted
//! brain (docs/qa/eris-errands.md): a turn that changed something and answered without checking is
//! asked once to check, with the same tools, and the words it answered first never reach the
//! person; a turn that only read, a brain that checked on its own and a desk with the check off are
//! never asked.

mod common;
mod support;

#[allow(dead_code)]
#[path = "errands/counted.rs"]
mod counted;
#[allow(dead_code)]
#[path = "errands/desk.rs"]
mod desk;
#[allow(dead_code)]
#[path = "errands/errand.rs"]
mod errand;
#[allow(dead_code)]
#[path = "errands/fixture.rs"]
mod fixture;
#[allow(dead_code)]
#[path = "errands/run.rs"]
mod run;
#[allow(dead_code)]
#[path = "errands/scripted.rs"]
mod scripted;

use std::sync::{Arc, Mutex};
use std::time::Duration;

use common::Echo;
use desk_brain::{Brain, TurnRequest};
use desk_core::{CHECK_COMMAND, CHECK_LINE};
use errand::{Call, Errand, Script};
use run::{Outcome, Status};
use scripted::Scripted;
use serde_json::{Value, json};

/// A scripted turn ends well within this.
const LIMIT: Duration = Duration::from_secs(30);
/// The check's tool, as a turn offers it.
const CHECK_TOOL: &str = "desk_eris_check";

fn named(id: &str) -> Errand {
    errand::read(&errand::folder().join(format!("{id}.json")))
}

/// Each errand's outcome, and the turns its brain was asked.
fn run_all(tag: &str, errands: &[Errand], echo: &Echo) -> Vec<(Outcome, Vec<TurnRequest>)> {
    let brains: Mutex<Vec<Arc<Scripted>>> = Mutex::default();
    let report = run::all(
        "scripted",
        None,
        errands,
        &run::folder(tag),
        LIMIT,
        |errand, _| {
            let brain = Scripted::turns(echo.url(), &scripted::played(errand));
            brains.lock().unwrap().push(brain.clone());
            brain as Arc<dyn Brain>
        },
    );
    let brains = brains.into_inner().unwrap();
    let asked = brains.iter().map(|b| b.asked.lock().unwrap().clone());
    report.errands.into_iter().zip(asked).collect()
}

fn done(outcome: &Outcome) {
    let why = &outcome.reason;
    assert_eq!(outcome.status, Status::Done, "{}: {why:?}", outcome.id);
}

/// The turns that asked the brain to check.
fn checks(asked: &[TurnRequest]) -> Vec<&TurnRequest> {
    let check = |r: &&TurnRequest| r.message.content.iter().any(|p| p.text == CHECK_LINE);
    asked.iter().filter(check).collect()
}

fn tools(request: &TurnRequest) -> Vec<String> {
    let tools = request.tools.iter().flatten();
    tools.map(|t| t.name.clone()).collect()
}

fn check_call(state: &str) -> Call {
    let parts = json!({ "parts": [{ "part": "장보기 노트에 우유", "state": state }] });
    Call {
        command: CHECK_COMMAND.to_owned(),
        args: parts.as_object().cloned().unwrap(),
    }
}

#[test]
fn a_missed_part_is_caught_before_she_says_done() {
    let echo = Echo::start();
    let errand = named("notes-two-lists");
    let first = errand.script.say.clone();
    let [(outcome, asked)] = &run_all("caught", &[errand], &echo)[..] else {
        panic!("one errand");
    };
    done(outcome);
    // Asked once, in the same session, with the turn's own tools.
    let checks = checks(asked);
    assert_eq!(checks.len(), 1, "asked to check once");
    assert_eq!(asked.len(), 2, "the line, then the check");
    assert_eq!(tools(checks[0]), tools(&asked[0]));
    // Her words after the check are the ones the person gets: she is told all she was told before.
    assert_eq!(checks[0].context, asked[0].context);
    let facts = checks[0].context.as_ref().unwrap().facts.as_ref().unwrap();
    for id in ["desk.eris.persona", "desk.eris.talk"] {
        assert!(facts.iter().any(|fact| fact.id == id), "{id}: {facts:?}");
    }
    assert!(tools(&asked[0]).contains(&CHECK_TOOL.to_owned()));
    assert_eq!(
        checks[0].message.content.last().unwrap().text,
        outcome_line()
    );
    // Her first words ("다 했어요") never reached the person; her words after the check did.
    assert!(!outcome.words.contains(&first), "{}", outcome.words);
    assert!(outcome.words.contains("확인했어요"), "{}", outcome.words);
    let checked = outcome.ran.iter().filter(|(id, _)| id == CHECK_COMMAND);
    assert_eq!(checked.count(), 2, "the gap, then the fix");
}

fn outcome_line() -> String {
    named("notes-two-lists").line
}

#[test]
fn a_brain_that_checked_on_its_own_is_not_asked() {
    let echo = Echo::start();
    let mut errand = named("notes-append-milk");
    errand.script.calls.push(check_call("met"));
    let [(outcome, asked)] = &run_all("own", &[errand.clone()], &echo)[..] else {
        panic!("one errand");
    };
    done(outcome);
    assert!(checks(asked).is_empty());
    assert_eq!(asked.len(), 1);
    assert!(outcome.words.contains(&errand.script.say));
}

#[test]
fn a_turn_that_only_read_is_not_asked() {
    let echo = Echo::start();
    let errand = named("files-read-todo");
    let [(outcome, asked)] = &run_all("read", &[errand], &echo)[..] else {
        panic!("one errand");
    };
    done(outcome);
    assert!(tools(&asked[0]).contains(&CHECK_TOOL.to_owned()));
    assert!(
        checks(asked).is_empty(),
        "nothing changed: nothing to check"
    );
    assert!(outcome.ran.iter().all(|(id, _)| id != CHECK_COMMAND));
}

#[test]
fn with_the_check_off_she_is_never_asked() {
    let echo = Echo::start();
    let mut errand = named("notes-append-milk");
    errand
        .settings
        .insert("eris.check".to_owned(), Value::Bool(false));
    let [(outcome, asked)] = &run_all("off", &[errand.clone()], &echo)[..] else {
        panic!("one errand");
    };
    done(outcome);
    assert!(!tools(&asked[0]).contains(&CHECK_TOOL.to_owned()));
    assert!(checks(asked).is_empty());
    assert!(outcome.words.contains(&errand.script.say));
}

#[test]
fn a_brain_that_ignores_the_request_is_asked_once_and_its_words_stand() {
    let echo = Echo::start();
    let mut errand = named("notes-append-milk");
    let after = "장보기 노트에 넣어 뒀어요.";
    errand.check = Some(Script {
        calls: Vec::new(),
        say: after.to_owned(),
    });
    let [(outcome, asked)] = &run_all("ignored", &[errand.clone()], &echo)[..] else {
        panic!("one errand");
    };
    done(outcome);
    assert_eq!(checks(asked).len(), 1);
    assert_eq!(asked.len(), 2, "asked once, never again");
    assert!(outcome.words.contains(after), "{}", outcome.words);
    assert!(!outcome.words.contains(&errand.script.say));
}

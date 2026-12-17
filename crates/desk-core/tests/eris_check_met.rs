//! Her loop's end check, asked of the decision model first (ADR 0801): a turn that changed
//! something and answered without checking is not asked to check when the decision model is sure
//! the line was met; when it is not sure, the brain is asked once, as before (ADR 0671).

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

use std::collections::BTreeMap;
use std::sync::{Arc, Mutex};
use std::time::Duration;

use common::Echo;
use desk_brain::{Brain, TurnRequest};
use desk_core::CHECK_LINE;
use desk_intent::fake::FakeDecisions;
use desk_intent::{Decision, MET, Scored, Thresholds};
use errand::{Errand, Script};
use run::{Outcome, Status};
use scripted::Scripted;

const LIMIT: Duration = Duration::from_secs(30);
const MODEL: &str = "provider/model-1";

fn thresholds() -> Thresholds {
    let scored = Scored {
        model: MODEL.into(),
        threshold: 0.8,
        stricter: 0.9,
        false_acts: 0.0,
        acts: 0.8,
        examples: 40,
    };
    Thresholds(BTreeMap::from([
        ("en".to_owned(), Some(scored.clone())),
        ("ko".to_owned(), Some(scored)),
    ]))
}

/// The errand's outcome and the turns its brain was asked, on a desk whose decision model says
/// `met` with `sure`; and what that model was asked.
fn run_met(
    tag: &str,
    errand: Errand,
    met: &str,
    sure: f64,
) -> (Outcome, Vec<TurnRequest>, Arc<FakeDecisions>) {
    run_met_on(tag, errand, met, sure, false)
}

/// As `run_met`; `beside`, on a desk whose turns go to another brain than endue AI's, the person
/// letting the decision model be asked (ADR 0805).
fn run_met_on(
    tag: &str,
    errand: Errand,
    met: &str,
    sure: f64,
    beside: bool,
) -> (Outcome, Vec<TurnRequest>, Arc<FakeDecisions>) {
    let echo = Echo::start();
    let decisions = Arc::new(FakeDecisions::answering(Decision::picked(
        MODEL,
        &[(MET, met, sure)],
    )));
    let given = Arc::clone(&decisions) as Arc<dyn desk_intent::Decide>;
    fixture::DECIDING.with(|deciding| *deciding.borrow_mut() = Some((given, thresholds())));
    fixture::BESIDE.with(|cell| cell.set(beside));
    let brains: Mutex<Vec<Arc<Scripted>>> = Mutex::default();
    let report = run::all(
        "scripted",
        None,
        &[errand],
        &run::folder(tag),
        LIMIT,
        |errand, _| {
            let brain = Scripted::turns(echo.url(), &scripted::played(errand));
            brains.lock().unwrap().push(brain.clone());
            brain as Arc<dyn Brain>
        },
    );
    fixture::DECIDING.with(|deciding| *deciding.borrow_mut() = None);
    fixture::BESIDE.with(|cell| cell.set(false));
    let asked = brains.into_inner().unwrap()[0]
        .asked
        .lock()
        .unwrap()
        .clone();
    let outcome = report.errands.into_iter().next().unwrap();
    (outcome, asked, decisions)
}

fn named(id: &str) -> Errand {
    errand::read(&errand::folder().join(format!("{id}.json")))
}

fn checks(asked: &[TurnRequest]) -> usize {
    let check = |r: &&TurnRequest| r.message.content.iter().any(|p| p.text == CHECK_LINE);
    asked.iter().filter(check).count()
}

#[test]
fn a_request_the_decision_model_sees_met_is_not_checked_again() {
    let errand = named("notes-append-milk");
    let said = errand.script.say.clone();
    let (outcome, asked, decisions) = run_met("met-sure", errand, "yes", 0.95);
    assert_eq!(outcome.status, Status::Done, "{:?}", outcome.reason);
    assert_eq!(checks(&asked), 0);
    assert_eq!(asked.len(), 1, "the line alone");
    assert!(outcome.words.contains(&said), "{}", outcome.words);
    // Asked once about the work: the commands it ran and her answer, as context.
    let asked = decisions.asked();
    let met: Vec<_> = asked
        .iter()
        .filter(|r| r.questions.contains_key(MET))
        .collect();
    assert_eq!(met.len(), 1);
    let context = met[0].context.as_deref().unwrap();
    assert!(context.contains(": done\n"), "{context}");
    assert!(context.ends_with(said.trim()), "{context}");
}

#[test]
fn a_request_it_is_not_sure_of_is_checked_as_before() {
    let mut errand = named("notes-append-milk");
    let after = "장보기 노트에 넣어 뒀어요.";
    errand.check = Some(Script {
        calls: Vec::new(),
        say: after.to_owned(),
    });
    let (outcome, asked, _) = run_met("met-unsure", errand.clone(), "yes", 0.6);
    assert_eq!(outcome.status, Status::Done, "{:?}", outcome.reason);
    assert_eq!(checks(&asked), 1);
    assert_eq!(asked.len(), 2, "the line, then the check");
    assert!(outcome.words.contains(after), "{}", outcome.words);
    assert!(!outcome.words.contains(&errand.script.say));
}

#[test]
fn another_brain_checks_by_itself() {
    // While another brain answers, her answer and the commands she ran stay on this computer
    // (ADR 0805): the decision model is not asked, the brain checks as before.
    let mut errand = named("notes-append-milk");
    let after = "장보기 노트에 넣어 뒀어요.";
    errand.check = Some(Script {
        calls: Vec::new(),
        say: after.to_owned(),
    });
    let (outcome, asked, decisions) = run_met_on("met-beside", errand, "yes", 0.95, true);
    assert_eq!(outcome.status, Status::Done, "{:?}", outcome.reason);
    assert_eq!(checks(&asked), 1);
    assert!(outcome.words.contains(after), "{}", outcome.words);
    let met = decisions.asked();
    assert!(
        met.iter()
            .all(|r| !r.questions.contains_key(MET) && r.context.is_none()),
        "{met:?}"
    );
}

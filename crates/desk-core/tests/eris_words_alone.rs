//! A line the decision model is sure needs words alone (ADR 0799). Her Eris on endue AI answers in
//! words only, so a turn that offers the desk's tools goes straight to the brain after it (ADR
//! 0794). The decision model, asked first, says which way a line goes: one it is sure needs words
//! alone stays with the words brain and offers no tool, so a greeting is answered at once instead
//! of waiting on the work brain; one that needs the desk's things still goes to the work brain.

mod common;
mod eris_brain;
mod support;

use std::collections::BTreeMap;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};

use common::Echo;
use desk_brain::{
    Brain, BrainFailure, CreateSessionRequest, Lease, LeaseAcquireRequest, LeaseRenewRequest,
    Session, ToolResultRequest, TurnEvent, TurnRequest,
};
use desk_brain_endue::HttpBrain;
use desk_core::Brains;
use desk_intent::fake::FakeDecisions;
use desk_intent::{ChoiceAnswer, Decided, Decision, Scored, Thresholds};
use support::*;

use eris_brain::*;

/// A brain in words only: it refuses every turn that offers tools, keeping each turn it was asked.
struct Words {
    inner: HttpBrain,
    asked: AtomicUsize,
    offered: Mutex<Vec<bool>>,
}

macro_rules! pass {
    ($($name:ident($($arg:ident: $ty:ty),*) -> $out:ty;)*) => {$(
        fn $name(&self, $($arg: $ty),*) -> Result<$out, BrainFailure> {
            self.inner.$name($($arg),*)
        }
    )*};
}

impl Brain for Words {
    pass! {
        create_session(request: &CreateSessionRequest) -> Session;
        get_session(session: &str) -> Session;
        get_lease(session: &str) -> Lease;
        acquire_lease(session: &str, request: &LeaseAcquireRequest) -> Lease;
        renew_lease(session: &str, lease: &str, request: &LeaseRenewRequest) -> Lease;
        release_lease(session: &str, lease: &str) -> ();
        list_spaces() -> desk_brain::SpaceList;
    }
    fn create_turn(
        &self,
        session: &str,
        request: &TurnRequest,
        on: &mut dyn FnMut(TurnEvent),
    ) -> Result<(), BrainFailure> {
        self.asked.fetch_add(1, Ordering::SeqCst);
        self.offered.lock().unwrap().push(request.tools.is_some());
        if request.tools.is_some() {
            return Err(BrainFailure::Unreachable(
                "does not run the desk's tools".to_owned(),
            ));
        }
        self.inner.create_turn(session, request, on)
    }
    fn submit_tool_result(
        &self,
        session: &str,
        turn: &str,
        request: &ToolResultRequest,
        on: &mut dyn FnMut(TurnEvent),
    ) -> Result<(), BrainFailure> {
        self.inner.submit_tool_result(session, turn, request, on)
    }
}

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

/// The decision model's answer: no row of the desk's, the line's way and its depth.
fn deciding(way: &str, sure: f64) -> Arc<FakeDecisions> {
    let answer = |choice: &str, confidence: f64| ChoiceAnswer {
        choice: choice.to_owned(),
        confidence: Some(confidence),
        probabilities: None,
    };
    let answers = BTreeMap::from([
        ("action".to_owned(), answer("chat", 0.95)),
        ("way".to_owned(), answer(way, sure)),
        ("depth".to_owned(), answer("light", 0.9)),
    ]);
    Arc::new(FakeDecisions::answering(Decision::Decided(Decided {
        decided: true,
        answers,
        model: MODEL.to_owned(),
        ms: 80,
    })))
}

/// A desk whose talk brain answers in words only, with a work brain after it.
fn desk(tag: &str, echo: &Echo, decisions: Arc<FakeDecisions>) -> DeskOf {
    let words = Arc::new(Words {
        inner: HttpBrain::new(echo.url()).unwrap(),
        asked: AtomicUsize::new(0),
        offered: Mutex::default(),
    });
    let work = errands(echo, 0);
    let brains = Brains::default()
        .with_endue_words(words.clone())
        .with_codex(work.clone());
    let (core, deliveries) = core_choosing_deciding(brains, &home(tag), decisions, thresholds());
    DeskOf {
        core,
        deliveries,
        words,
        work,
    }
}

struct DeskOf {
    core: Arc<desk_core::Core>,
    deliveries: std::sync::mpsc::Receiver<desk_core::Delivery>,
    words: Arc<Words>,
    work: Arc<Errands>,
}

#[test]
fn a_line_sure_to_need_words_alone_stays_with_the_words_brain() {
    let echo = Echo::start();
    let decisions = deciding("words", 0.95);
    let desk = desk("eris-words-alone", &echo, decisions.clone());
    let turn = say(&desk.core, "How are you today?");
    let steps = play(&desk.core, &desk.deliveries, &turn);
    assert_eq!(steps.last().unwrap()["kind"], "completed");
    // The decision model was asked once, with the way and the depth.
    let asked = decisions.asked();
    assert_eq!(asked.len(), 1);
    assert!(asked[0].questions.contains_key("way"));
    assert!(asked[0].questions.contains_key("depth"));
    // The words brain answered, offered no tool; the work brain was never asked.
    assert_eq!(desk.words.asked.load(Ordering::SeqCst), 1);
    assert_eq!(*desk.words.offered.lock().unwrap(), vec![false]);
    assert!(desk.work.asked.lock().unwrap().is_empty());
}

#[test]
fn a_line_that_needs_the_desks_things_goes_to_the_work_brain() {
    let echo = Echo::start();
    for (tag, way, sure) in [
        ("eris-words-things", "desk", 0.95),
        ("eris-words-unsure", "words", 0.6),
    ] {
        let desk = desk(tag, &echo, deciding(way, sure));
        let turn = say(&desk.core, "Check my latest mail");
        let steps = play(&desk.core, &desk.deliveries, &turn);
        assert_eq!(steps.last().unwrap()["kind"], "completed", "{tag}");
        assert_eq!(desk.words.asked.load(Ordering::SeqCst), 0, "{tag}");
        assert_eq!(desk.work.asked.lock().unwrap().len(), 1, "{tag}");
    }
}

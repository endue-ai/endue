//! Any brain, with its tool calls counted as they stream to the core: every call of a turn,
//! desk-tools and desk-remember too, which the turn's steps do not show; how often it was asked and what
//! that took; and what it was told of the calls that failed.

use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};

use desk_brain::{
    Brain, BrainFailure, Closes, CreateSessionRequest, Lease, LeaseAcquireRequest,
    LeaseRenewRequest, Session, ToolResultRequest, TurnEvent, TurnRequest, TurnUsage,
};
use desk_core::CHECK_LINE;

pub struct Counted {
    inner: Mutex<Arc<dyn Brain>>,
    calls: AtomicUsize,
    /// The pictures the person's lines reached the brain with (ED-12).
    pictures: AtomicUsize,
    /// The turns the brain was asked, and the facts the last one's context carried.
    turns: AtomicUsize,
    facts: Mutex<Vec<String>>,
    /// How often it was asked: for the turns, and with each result it went on from.
    answers: AtomicUsize,
    /// The tokens its answers took since `used` was asked, where it counts them.
    used: Mutex<Option<TurnUsage>>,
    /// What it was told of each call that failed since `failures` was asked.
    failures: Mutex<Vec<String>>,
}

impl Counted {
    pub fn new(inner: Arc<dyn Brain>) -> Arc<Self> {
        Arc::new(Self {
            inner: Mutex::new(inner),
            calls: AtomicUsize::new(0),
            pictures: AtomicUsize::new(0),
            turns: AtomicUsize::new(0),
            facts: Mutex::default(),
            answers: AtomicUsize::new(0),
            used: Mutex::default(),
            failures: Mutex::default(),
        })
    }

    /// Another brain from the next conversation on, counted along.
    pub fn becomes(&self, brain: Arc<dyn Brain>) {
        *self.inner.lock().unwrap() = brain;
    }

    fn inner(&self) -> Arc<dyn Brain> {
        self.inner.lock().unwrap().clone()
    }

    pub fn turns(&self) -> usize {
        self.turns.load(Ordering::SeqCst)
    }

    /// How often it was asked for an answer. The results of calls made together but the last one ask
    /// for none.
    pub fn answers(&self) -> usize {
        self.answers.load(Ordering::SeqCst)
    }

    /// What its answers took since the last time this was asked, where it counts that.
    pub fn used(&self) -> Option<TurnUsage> {
        self.used.lock().unwrap().take()
    }

    /// The facts the last turn's context carried.
    pub fn facts(&self) -> Vec<String> {
        self.facts.lock().unwrap().clone()
    }

    /// Why its calls failed, as it was told since the last time this was asked.
    pub fn failures(&self) -> Vec<String> {
        std::mem::take(&mut *self.failures.lock().unwrap())
    }

    pub fn calls(&self) -> usize {
        self.calls.load(Ordering::SeqCst)
    }

    pub fn pictures(&self) -> usize {
        self.pictures.load(Ordering::SeqCst)
    }

    /// Ask the brain by `ask`, with its calls counted and the answer that came.
    fn counting<T>(
        &self,
        on: &mut dyn FnMut(TurnEvent),
        ask: impl FnOnce(&mut dyn FnMut(TurnEvent)) -> T,
    ) -> T {
        let mut answered = false;
        let asked = ask(&mut |event| {
            let called = matches!(event, TurnEvent::ToolCall(_));
            self.calls.fetch_add(usize::from(called), Ordering::SeqCst);
            answered |= called || matches!(event, TurnEvent::TextDelta(_));
            if let TurnEvent::TurnCompleted(over) = &event {
                add(&mut self.used.lock().unwrap(), over.usage.as_ref());
            }
            on(event);
        });
        self.answers
            .fetch_add(usize::from(answered), Ordering::SeqCst);
        asked
    }
}

/// Count `more` along, but for a guess at what a model took that does not count.
fn add(used: &mut Option<TurnUsage>, more: Option<&TurnUsage>) {
    let Some(more) = more.filter(|more| more.about != Some(true)) else {
        return;
    };
    let had = used.take();
    let (input, output) = had.as_ref().map_or((0, 0), |had| (had.input, had.output));
    let cached = had.and_then(|had| had.cached).unwrap_or(0) + more.cached.unwrap_or(0);
    *used = Some(TurnUsage {
        input: input + more.input,
        output: output + more.output,
        cached: Some(cached),
        about: None,
    });
}

impl Brain for Counted {
    fn create_session(&self, request: &CreateSessionRequest) -> Result<Session, BrainFailure> {
        self.inner().create_session(request)
    }

    fn get_session(&self, session: &str) -> Result<Session, BrainFailure> {
        self.inner().get_session(session)
    }

    fn create_turn(
        &self,
        session: &str,
        request: &TurnRequest,
        on: &mut dyn FnMut(TurnEvent),
    ) -> Result<(), BrainFailure> {
        let pictures = request
            .message
            .content
            .iter()
            .filter(|p| p.as_image().is_some());
        self.pictures.fetch_add(pictures.count(), Ordering::SeqCst);
        self.turns.fetch_add(1, Ordering::SeqCst);
        // The desk's check of a turn (ADR 0671) tells what the line's turn told, whose facts stand.
        let check = request.message.content.iter().any(|p| p.text == CHECK_LINE);
        let context = request.context.as_ref().and_then(|c| c.facts.as_ref());
        let facts = context.into_iter().flatten().map(|f| f.text.clone());
        if !check {
            *self.facts.lock().unwrap() = facts.collect();
        }
        self.counting(on, |on| self.inner().create_turn(session, request, on))
    }

    fn submit_tool_result(
        &self,
        session: &str,
        turn: &str,
        request: &ToolResultRequest,
        on: &mut dyn FnMut(TurnEvent),
    ) -> Result<(), BrainFailure> {
        if request.is_error == Some(true) {
            let told = &request.output["error"]["message"];
            let why = told
                .as_str()
                .map_or(request.output.to_string(), str::to_owned);
            self.failures.lock().unwrap().push(why);
        }
        self.counting(on, |on| {
            self.inner().submit_tool_result(session, turn, request, on)
        })
    }

    fn closes(&self) -> Closes {
        self.inner().closes()
    }

    fn end_turn(
        &self,
        session: &str,
        turn: &str,
        request: &ToolResultRequest,
        words: &str,
        on: &mut dyn FnMut(TurnEvent),
    ) -> Result<bool, BrainFailure> {
        self.inner().end_turn(session, turn, request, words, on)
    }

    fn get_lease(&self, session: &str) -> Result<Lease, BrainFailure> {
        self.inner().get_lease(session)
    }

    fn acquire_lease(
        &self,
        session: &str,
        request: &LeaseAcquireRequest,
    ) -> Result<Lease, BrainFailure> {
        self.inner().acquire_lease(session, request)
    }

    fn renew_lease(
        &self,
        session: &str,
        lease: &str,
        request: &LeaseRenewRequest,
    ) -> Result<Lease, BrainFailure> {
        self.inner().renew_lease(session, lease, request)
    }

    fn release_lease(&self, session: &str, lease: &str) -> Result<(), BrainFailure> {
        self.inner().release_lease(session, lease)
    }
}

#[test]
fn a_guess_at_what_an_answer_took_is_not_counted() {
    let took = |about| TurnUsage {
        input: 10,
        output: 2,
        cached: None,
        about,
    };
    let mut used = None;
    add(&mut used, Some(&took(Some(true))));
    add(&mut used, None);
    assert_eq!(used, None);
    add(&mut used, Some(&took(None)));
    add(&mut used, Some(&took(Some(false))));
    let read = used.map(|used| (used.input, used.output, used.cached));
    assert_eq!(read, Some((20, 4, Some(0))));
}

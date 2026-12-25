//! A brain whose sessions are fine and whose turns go as planned (eris_stand_ins.rs,
//! brain_ask_fallback.rs): it keeps its sessions on this computer, as Codex and Claude Code do
//! while nobody is signed in to them or their model is out of reach.

use std::collections::VecDeque;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::Duration;

use super::common::Echo;
use desk_brain::{
    Brain, BrainFailure, CreateSessionRequest, Lease, LeaseAcquireRequest, LeaseRenewRequest,
    Session, SpaceList, ToolResultRequest, TurnEvent, TurnRequest,
};
use desk_brain_endue::HttpBrain;

/// brain-echo, except that each turn fails with the plan's next failure and `None` answers. The
/// last one of the plan stays.
pub struct Planned {
    inner: HttpBrain,
    plan: Mutex<VecDeque<Option<BrainFailure>>>,
    takes: Duration,
    turns: AtomicUsize,
}

impl Planned {
    pub fn new(echo: &Echo, plan: impl IntoIterator<Item = Option<BrainFailure>>) -> Arc<Self> {
        Self::taking(echo, Duration::ZERO, plan)
    }

    /// One whose every turn takes `takes` before it goes as planned.
    pub fn taking(
        echo: &Echo,
        takes: Duration,
        plan: impl IntoIterator<Item = Option<BrainFailure>>,
    ) -> Arc<Self> {
        Arc::new(Self {
            inner: HttpBrain::new(echo.url()).unwrap(),
            plan: Mutex::new(plan.into_iter().collect()),
            takes,
            turns: AtomicUsize::new(0),
        })
    }

    /// How many turns it was asked.
    pub fn turns(&self) -> usize {
        self.turns.load(Ordering::SeqCst)
    }
}

/// Out of reach for a reason that may pass.
pub fn away() -> Option<BrainFailure> {
    Some(BrainFailure::Unreachable("away".to_owned()))
}

macro_rules! pass {
    ($($name:ident($($arg:ident: $ty:ty),*) -> $out:ty;)*) => {$(
        fn $name(&self, $($arg: $ty),*) -> Result<$out, BrainFailure> {
            self.inner.$name($($arg),*)
        }
    )*};
}

impl Brain for Planned {
    pass! {
        create_session(request: &CreateSessionRequest) -> Session;
        get_session(session: &str) -> Session;
        get_lease(session: &str) -> Lease;
        acquire_lease(session: &str, request: &LeaseAcquireRequest) -> Lease;
        renew_lease(session: &str, lease: &str, request: &LeaseRenewRequest) -> Lease;
        release_lease(session: &str, lease: &str) -> ();
        list_spaces() -> SpaceList;
    }
    fn create_turn(
        &self,
        session: &str,
        request: &TurnRequest,
        on: &mut dyn FnMut(TurnEvent),
    ) -> Result<(), BrainFailure> {
        self.turns.fetch_add(1, Ordering::SeqCst);
        thread::sleep(self.takes);
        let next = {
            let mut plan = self.plan.lock().unwrap();
            let next = plan.front().cloned().flatten();
            if plan.len() > 1 {
                plan.pop_front();
            }
            next
        };
        match next {
            Some(failure) => Err(failure),
            None => self.inner.create_turn(session, request, on),
        }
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

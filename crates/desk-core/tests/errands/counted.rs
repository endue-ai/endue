//! Any brain, with its tool calls counted as they stream to the core: every call of a turn,
//! desk-tools and desk-remember too, which the turn's steps do not show.

use std::sync::Arc;
use std::sync::atomic::{AtomicUsize, Ordering};

use desk_brain::{
    Brain, BrainFailure, CreateSessionRequest, Lease, LeaseAcquireRequest, LeaseRenewRequest,
    Session, ToolResultRequest, TurnEvent, TurnRequest,
};

pub struct Counted {
    inner: Arc<dyn Brain>,
    calls: AtomicUsize,
    /// The pictures the person's lines reached the brain with (ED-12).
    pictures: AtomicUsize,
}

impl Counted {
    pub fn new(inner: Arc<dyn Brain>) -> Arc<Self> {
        Arc::new(Self {
            inner,
            calls: AtomicUsize::new(0),
            pictures: AtomicUsize::new(0),
        })
    }

    pub fn calls(&self) -> usize {
        self.calls.load(Ordering::SeqCst)
    }

    pub fn pictures(&self) -> usize {
        self.pictures.load(Ordering::SeqCst)
    }

    fn count<'a>(&'a self, on: &'a mut dyn FnMut(TurnEvent)) -> impl FnMut(TurnEvent) + 'a {
        move |event| {
            if matches!(event, TurnEvent::ToolCall(_)) {
                self.calls.fetch_add(1, Ordering::SeqCst);
            }
            on(event);
        }
    }
}

impl Brain for Counted {
    fn create_session(&self, request: &CreateSessionRequest) -> Result<Session, BrainFailure> {
        self.inner.create_session(request)
    }

    fn get_session(&self, session: &str) -> Result<Session, BrainFailure> {
        self.inner.get_session(session)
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
        self.inner
            .create_turn(session, request, &mut self.count(on))
    }

    fn submit_tool_result(
        &self,
        session: &str,
        turn: &str,
        request: &ToolResultRequest,
        on: &mut dyn FnMut(TurnEvent),
    ) -> Result<(), BrainFailure> {
        let mut counting = self.count(on);
        self.inner
            .submit_tool_result(session, turn, request, &mut counting)
    }

    fn get_lease(&self, session: &str) -> Result<Lease, BrainFailure> {
        self.inner.get_lease(session)
    }

    fn acquire_lease(
        &self,
        session: &str,
        request: &LeaseAcquireRequest,
    ) -> Result<Lease, BrainFailure> {
        self.inner.acquire_lease(session, request)
    }

    fn renew_lease(
        &self,
        session: &str,
        lease: &str,
        request: &LeaseRenewRequest,
    ) -> Result<Lease, BrainFailure> {
        self.inner.renew_lease(session, lease, request)
    }

    fn release_lease(&self, session: &str, lease: &str) -> Result<(), BrainFailure> {
        self.inner.release_lease(session, lease)
    }
}

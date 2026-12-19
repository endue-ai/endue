//! Turns that run side by side (ADR 0727). A brain session takes one turn at a time, and a turn
//! holds its session through every tool call and every approval it waits for. So when a turn
//! comes while another holds the conversation's session, it runs on a lane: a session of its own
//! on the same brain (`sibling`), which reads first what was said before it in the conversation
//! (`Line::primer`). The desk's session stays the conversation's; a lane's approvals count as the
//! conversation's (ADR 0464); a lane's session is let go once its turn ends, unless a line follows
//! the turn (ADR 0779, `follow.rs`): the lane is handed to it. At most `MAX_LANES` run at once; a
//! turn past them waits for the conversation's session, as every turn did before. A turn handed to
//! the next brain, by a brain that answers in words only or one out of reach, runs on that brain the
//! same way (ADR 0794), so no turn waits behind another on a brain it was handed to.

use std::sync::atomic::Ordering;
use std::sync::{Arc, PoisonError, Weak};

use super::follow::Place;
use super::{Conversation, Fallback, Line};

/// The most turns that run beside the conversation's own at once: with it, six lines of work.
pub(crate) const MAX_LANES: usize = 5;

impl Conversation {
    /// Whether a turn holds this conversation's session now.
    pub(crate) fn busy(&self) -> bool {
        self.state.try_lock().is_err()
    }

    /// Run turn `turn` on this conversation's session when it is free, else on a lane of its own;
    /// once it ends, `place` hands what it ran on to a line that follows it.
    pub(super) fn run_free(
        self: &Arc<Self>,
        turn: &str,
        line: Line<'_>,
        fallback: Option<&Fallback>,
        place: &Place,
    ) {
        let Some(lane) = self.lane() else {
            // The session is free, or every lane runs: the turn takes the session, or waits for
            // it, and the session has heard what was said before.
            let line = Line {
                primer: None,
                ..line
            };
            self.run(turn, line, fallback, None);
            return self.hand_on(place, None);
        };
        lane.run(turn, line, fallback, None);
        self.hand_on(place, Some(lane));
    }

    /// Who runs turn `turn`: this conversation, or, when this brain answers in words only and the
    /// turn offers the desk's tools, the first brain after it that answers now, with the chain
    /// after that one (ADR 0794). The turn never waits on a brain that would only refuse it.
    pub(super) fn runner(
        self: &Arc<Self>,
        turn: &str,
        fallback: Option<Fallback>,
    ) -> (Arc<Self>, Option<Fallback>) {
        let tools = self.tools();
        if !self.options.words_only || !tools.as_ref().is_some_and(|tools| tools.offers(turn)) {
            return (Arc::clone(self), fallback);
        }
        match fallback.as_ref().and_then(Fallback::next) {
            Some((name, to, rest)) => {
                tools.inspect(|tools| tools.handed(turn, name));
                (to, Some(rest))
            }
            None => (Arc::clone(self), fallback),
        }
    }

    /// Run turn `turn`, handed over by a brain that could not answer it (ADR 0094): on this
    /// conversation's session when it is free, else on a lane of its own, as `run_free` does.
    pub(super) fn run_handed(
        self: &Arc<Self>,
        turn: &str,
        line: Line<'_>,
        fallback: Option<&Fallback>,
        prefix: Option<&str>,
    ) {
        let (runs, fallback) = self.runner(turn, fallback.cloned());
        if !Arc::ptr_eq(&runs, self) {
            return runs.run_handed(turn, line, fallback.as_ref(), prefix);
        }
        let Some(lane) = self.lane() else {
            let line = Line {
                primer: None,
                ..line
            };
            return self.run(turn, line, fallback.as_ref(), prefix);
        };
        lane.run(turn, line, fallback.as_ref(), prefix);
        lane.let_go();
        self.lanes.fetch_sub(1, Ordering::SeqCst);
    }

    /// A lane for a turn that comes while the session is held; none while it is free or full.
    fn lane(self: &Arc<Self>) -> Option<Arc<Self>> {
        if !self.busy() {
            return None;
        }
        self.lanes
            .try_update(Ordering::SeqCst, Ordering::SeqCst, |n| {
                (n < MAX_LANES).then_some(n + 1)
            })
            .ok()?;
        let lane = self.sibling(None);
        let _ = lane.lane_of.set(Arc::downgrade(self));
        Some(lane)
    }

    /// The session a turn's approvals count as (ADR 0464): a lane's turns are its conversation's.
    pub(super) fn conversation_session(&self, session: &str) -> String {
        if let Some(main) = self.lane_of.get().and_then(Weak::upgrade) {
            let seen = main
                .session_seen
                .lock()
                .unwrap_or_else(PoisonError::into_inner);
            return seen.clone().unwrap_or_else(|| session.to_owned());
        }
        let mut seen = self
            .session_seen
            .lock()
            .unwrap_or_else(PoisonError::into_inner);
        *seen = Some(session.to_owned());
        session.to_owned()
    }

    /// The main session to resume, never a lane's temporary one. A tool can hold the main
    /// session until the desk answers it. It publishes its session before calling the tool.
    pub(crate) fn recording_session(&self) -> Option<String> {
        if let Ok(state) = self.state.try_lock() {
            return state.store.session_id().map(str::to_owned);
        }
        let seen = self
            .session_seen
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .clone();
        // Before the first session opens, or without tool routing, there is no published id.
        seen.or_else(|| self.session_id())
    }

    /// A lane's turn ended: its session's lease goes, so the brain need not wait out its time.
    pub(super) fn let_go(&self) {
        let _ = self.lock().lease.release();
    }
}

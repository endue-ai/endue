//! After a turn (ADR 1011). A brain that keeps the conversation itself makes it shorter once in a while,
//! with notes its model writes. The turn has said that it is over and its session is free: this runs on
//! a thread of its own, so that neither its words nor the person's next line wait for it.

use std::sync::Arc;
use std::thread;
use std::time::Instant;

use super::Conversation;

/// What the desk's log calls it, beside the parts of a turn.
const PART: &str = "notes";

impl Conversation {
    /// Turn `turn`, which ran in `session`, is over. A lane's session goes with its turn, so nothing is
    /// made of it.
    pub(super) fn settle(&self, turn: &str, session: Option<String>) {
        let Some(session) = session.filter(|_| self.lane_of.get().is_none()) else {
            return;
        };
        let (brain, tools) = (Arc::clone(&self.brain), self.tools());
        let turn = turn.to_owned();
        let settling = move || {
            let asked = Instant::now();
            if let Some((took, tools)) = brain.settle(&session).zip(tools) {
                tools.timed(&turn, PART, asked.elapsed());
                tools.took(&turn, PART, &took);
            }
        };
        // With no thread to be had it is made shorter after the next one.
        let _ = thread::Builder::new()
            .name("desk-brain-settle".to_owned())
            .spawn(settling);
    }
}

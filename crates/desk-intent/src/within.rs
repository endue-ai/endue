//! Asking within a deadline (#1679). The desk waits for a decision only so long before the line
//! goes to the brain, but the call itself is given longer: it runs on a thread of its own to its
//! end, so an answer that comes late still lands and the client keeps what it opened, a warm
//! connection, for the next line.

use std::sync::Arc;
use std::sync::mpsc;
use std::thread;
use std::time::Duration;

use crate::Decide;
use crate::wire::{Decision, DecisionRequest};

/// What came of an ask within a deadline.
#[derive(Debug, Clone, PartialEq)]
pub enum Asked {
    /// The client's answer, in time: a decision or its error.
    Came(Result<Decision, String>),
    /// Nothing by the deadline; the call goes on without anyone waiting for it.
    Late,
}

/// Ask `decide` about `request` and wait `wait` at most.
pub fn ask_within(decide: &Arc<dyn Decide>, request: DecisionRequest, wait: Duration) -> Asked {
    let (tx, rx) = mpsc::channel();
    let decide = Arc::clone(decide);
    let spawned = thread::Builder::new()
        .name("decide".to_owned())
        .spawn(move || {
            let _ = tx.send(decide.decide(&request));
        });
    if let Err(error) = spawned {
        return Asked::Came(Err(format!("no thread to ask on: {error}")));
    }
    match rx.recv_timeout(wait) {
        Ok(answer) => Asked::Came(answer),
        Err(_) => Asked::Late,
    }
}

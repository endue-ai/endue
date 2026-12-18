//! endue AI's decision relay (`specs/platform/v0/decisions.openapi.yaml`, ADR 0462, ADR 0798):
//! which of the desk's own choices a short line means. An endue AI that does not serve it answers
//! 404, read as undecided [`UNSERVED`] so the desk leaves it alone for a while (#1679). The desk
//! waits [`DECISION_WAIT`] for an answer (desk-intent's `ask_within`), but a call runs up to
//! [`DECISION_HOLD`], never the 15 s of the rest: an answer past the wait still lands, and the
//! connection it opened stays warm for the next line instead of being dropped mid-answer.

use std::time::Duration;

use desk_intent::{Decide, Decision, DecisionRequest, UNSERVED};
use desk_sys::net::Method;

use crate::{ErrorKind, Platform, PlatformError, Result};

/// How long a decision may take before the line goes to the brain: the relay gives the model 500 ms.
pub const DECISION_WAIT: Duration = Duration::from_millis(600);

/// How long one call may run (#1679), past [`DECISION_WAIT`]: a new connection from far away takes
/// most of the wait before the request is even sent.
pub const DECISION_HOLD: Duration = Duration::from_secs(3);

const PATH: &str = "/api/v1/ai/desk/decisions";

impl Platform {
    /// Ask the decision model `request`'s questions; an undecided answer is a success. The call
    /// runs up to [`DECISION_HOLD`]; whoever asks decides how long to wait for it.
    pub fn decide(&self, request: &DecisionRequest) -> Result<Decision> {
        self.decide_within(request, DECISION_HOLD)
    }

    /// As [`Platform::decide`], the call given `wait` at most (scoring waits for every answer).
    pub fn decide_within(&self, request: &DecisionRequest, wait: Duration) -> Result<Decision> {
        let body = serde_json::to_value(request)
            .map_err(|e| PlatformError::unexpected("the questions", e))?;
        let wait = self.timeout.min(wait);
        self.read_within(Method::Post, PATH, Some(&body), "the decision", wait)
    }
}

impl Decide for Platform {
    fn decide(&self, request: &DecisionRequest) -> std::result::Result<Decision, String> {
        match Platform::decide(self, request) {
            Err(e) if e.kind == ErrorKind::NotFound => Ok(Decision::undecided(UNSERVED)),
            answer => answer.map_err(|e| e.to_string()),
        }
    }
}

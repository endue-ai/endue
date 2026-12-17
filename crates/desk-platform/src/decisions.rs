//! endue AI's decision relay (`specs/platform/v0/decisions.openapi.yaml`, ADR 0462, ADR 0798):
//! which of the desk's own choices a short line means. Proposed; until endue AI serves it, every
//! call fails and the line goes to the brain. A call waits [`DECISION_WAIT`] at most, never the
//! 15 s of the rest.

use std::time::Duration;

use desk_intent::{Decide, Decision, DecisionRequest};
use desk_sys::net::Method;

use crate::{Platform, PlatformError, Result};

/// How long a decision may take before the line goes to the brain: the relay gives the model 500 ms.
pub const DECISION_WAIT: Duration = Duration::from_millis(600);

const PATH: &str = "/api/v1/ai/desk/decisions";

impl Platform {
    /// Ask the decision model `request`'s questions; an undecided answer is a success.
    pub fn decide(&self, request: &DecisionRequest) -> Result<Decision> {
        let body = serde_json::to_value(request)
            .map_err(|e| PlatformError::unexpected("the questions", e))?;
        let wait = self.timeout.min(DECISION_WAIT);
        self.read_within(Method::Post, PATH, Some(&body), "the decision", wait)
    }
}

impl Decide for Platform {
    fn decide(&self, request: &DecisionRequest) -> std::result::Result<Decision, String> {
        Platform::decide(self, request).map_err(|e| e.to_string())
    }
}

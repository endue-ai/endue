//! A call the model must make (`tool_choice: "required"`), for a model that takes none: Claude from
//! 5.5 on refuses the whole request with a 400, and what a gateway makes of that has words of its own.
//! Such a request is asked once more without it. What the turn is told asks for the call as well
//! (`tools::offer`), so only the guarantee is lost.

use std::sync::atomic::{AtomicBool, Ordering};

use desk_brain::BrainFailure;
use desk_brain_endue::http::Response;
use serde_json::{Value, json};

use crate::overflow;

/// Why a request got no answer, and what that says of the call it forced.
pub struct Unanswered {
    why: BrainFailure,
    of: Of,
}

/// What a refusal is of.
#[derive(Clone, Copy, PartialEq, Eq)]
enum Of {
    /// It names the forced call.
    Forced,
    /// Perhaps of the forced call: the request was refused as it is, in words that do not say why.
    Perhaps,
    Other,
}

impl Unanswered {
    /// For a reason a forced call has nothing to do with.
    pub fn other(why: BrainFailure) -> Self {
        Self { why, of: Of::Other }
    }

    /// Refused with `status` and `body`, which read as `why`.
    pub fn refused(status: u16, body: &str, why: BrainFailure) -> Self {
        if !matches!(status, 400 | 404 | 422) || overflow::refused(&why).is_some() {
            return Self::other(why);
        }
        let body = body.to_lowercase();
        let names = body.contains("tool_choice") || body.contains("tool choice");
        let of = if names { Of::Forced } else { Of::Perhaps };
        Self { why, of }
    }
}

/// Whether a model is known to take no forced call.
#[derive(Default)]
pub struct Forced {
    never: AtomicBool,
}

impl Forced {
    /// Send `body` with `ask`, forcing a call when it is `required` and the model is not known to take
    /// none. Refused for that, or perhaps for that, it is sent once more without it.
    pub fn ask(
        &self,
        body: &mut Value,
        required: bool,
        ask: impl Fn(&Value) -> Result<Response, Unanswered>,
    ) -> Result<Response, BrainFailure> {
        if !required || self.never.load(Ordering::Relaxed) {
            return ask(body).map_err(|e| e.why);
        }
        body["tool_choice"] = json!("required");
        let refused = match ask(body) {
            Err(refused) if refused.of != Of::Other => refused.of,
            answered => return answered.map_err(|e| e.why),
        };
        if let Some(body) = body.as_object_mut() {
            body.remove("tool_choice");
        }
        let answered = ask(body).map_err(|e| e.why)?;
        if refused == Of::Forced {
            self.never.store(true, Ordering::Relaxed);
        }
        Ok(answered)
    }
}

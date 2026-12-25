//! How long a connection waits for the next call to its host (ADR 0981). A new one costs 0.3 s to
//! endue AI before anything is asked, half of what a question answered within a moment has.

use std::time::Duration;

use super::{Limits, Request, Response, fetch_limited};
use crate::Error;

/// How long a connection may have been quiet and still carry a call. One that lay longer may have
/// lost its other end without a word (the computer slept, the network changed), and a call on it
/// waits for nobody.
pub(super) const QUIET: Duration = Duration::from_secs(15);
/// The longest any connection is kept for `fetch_kept`. endue AI's end was still there after four
/// minutes and gone after seven (measured 2026-12-25).
pub const MAX_QUIET: Duration = Duration::from_secs(240);

/// `fetch_at_most` on a connection that may have been quiet for up to `quiet` (`MAX_QUIET` at most):
/// for a call that is asked again and again and is worth nothing late. One that finds nobody at the
/// other end fails at its timeout, so it needs a short one.
pub fn fetch_kept(request: &Request, max: u64, quiet: Duration) -> Result<Response, Error> {
    let limits = Limits {
        quiet: Some(quiet),
        ..Limits::default()
    };
    fetch_limited(request, max, limits)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_shared_agent_keeps_a_connection_as_long_as_any_call_may_ask_for() {
        let kept = super::super::agent().config().max_idle_age();
        assert_eq!(kept, MAX_QUIET);
        assert!(QUIET < MAX_QUIET);
    }
}

//! The reading thread: it holds one call to the relay open, reads each message that came and calls
//! again. A call that fails waits a little longer each time, up to a minute; a refused token ends the
//! reading, as another computer took the handle or the person stopped it on endue AI. A thread whose
//! reading was replaced, or whose host is gone, ends without a word.

use std::sync::{Arc, Weak};
use std::thread;
use std::time::Duration;

use desk_bridge::FriendsProblem;
use desk_platform::{ErrorKind, PlatformError};

use crate::shared::Shared;

/// The first wait after a failed call, doubled each time.
const FIRST_WAIT: Duration = Duration::from_secs(1);
const LONGEST_WAIT: Duration = Duration::from_secs(60);
/// Calls that fail in a row before the relay counts as not reached: one may be a change of network.
const FAILED: u32 = 2;

/// Read the relay as reading `turn`, until another takes its place.
pub fn start(shared: &Arc<Shared>, turn: u64) {
    let shared = Arc::downgrade(shared);
    let _ = thread::Builder::new()
        .name("desk-friends".to_owned())
        .spawn(move || run(&shared, turn));
}

fn run(shared: &Weak<Shared>, turn: u64) {
    let mut failures = 0u32;
    loop {
        let current = |s: &Arc<Shared>| s.relay(turn).map(|r| (r, s.options.wait));
        let Some((relay, wait)) = shared.upgrade().as_ref().and_then(current) else {
            return;
        };
        // The host is held only while a message is read, so dropping it ends the thread.
        let told = relay.poll(wait);
        let Some(shared) = shared.upgrade().filter(|s| s.relay(turn).is_some()) else {
            return;
        };
        match told {
            Ok(tasks) => {
                failures = 0;
                shared.stands(None);
                for task in &tasks {
                    shared.take(&relay, task);
                }
            }
            Err(error) => {
                failures = failures.saturating_add(1);
                let problem = problem(&error);
                if problem != FriendsProblem::Offline || failures >= FAILED {
                    shared.stands(Some(problem));
                }
                if problem == FriendsProblem::Refused {
                    return;
                }
                drop(shared);
                thread::sleep(wait_after(failures, error.kind));
            }
        }
    }
}

/// Why the relay is not read, in the person's terms.
pub fn problem(error: &PlatformError) -> FriendsProblem {
    match error.kind {
        ErrorKind::SignedOut | ErrorKind::Forbidden => FriendsProblem::Refused,
        ErrorKind::RateLimited { .. } => FriendsProblem::Limit,
        _ => FriendsProblem::Offline,
    }
}

/// How long to wait after the `failures`th failed call in a row.
pub fn wait_after(failures: u32, kind: ErrorKind) -> Duration {
    let doubled = FIRST_WAIT.saturating_mul(1 << failures.saturating_sub(1).min(6));
    let asked = match kind {
        ErrorKind::RateLimited { wait_secs } => Duration::from_secs(wait_secs),
        _ => Duration::ZERO,
    };
    doubled.max(asked).min(LONGEST_WAIT)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn waits_grow_to_a_minute() {
        let waits: Vec<u64> = (1..=8)
            .map(|n| wait_after(n, ErrorKind::Offline).as_secs())
            .collect();
        assert_eq!(waits, [1, 2, 4, 8, 16, 32, 60, 60]);
        let limited = ErrorKind::RateLimited { wait_secs: 900 };
        assert_eq!(wait_after(1, limited).as_secs(), 60);
        assert_eq!(wait_after(u32::MAX, ErrorKind::Failed).as_secs(), 60);
    }
}

//! The reading thread: it holds one call to the messenger open, does what each update asks and calls
//! again. A call that fails waits a little longer each time, up to a minute; a refused token ends the
//! reading. A thread whose reading was replaced, or whose host is gone, ends without a word.

use std::sync::{Arc, Weak};
use std::thread;
use std::time::{Duration, SystemTime};

use desk_bridge::MessengerProblem;

use crate::api::{Api, Fault};
use crate::shared::{Shared, lock};
use crate::updates::{LATE, number, read};

/// How long one call waits for a message. Short enough that a computer that slept through a call
/// notices its dead line soon after it wakes.
pub const HOLD: Duration = Duration::from_secs(30);
/// The first wait after a failed call, doubled each time.
const FIRST_WAIT: Duration = Duration::from_secs(1);
const LONGEST_WAIT: Duration = Duration::from_secs(60);
/// Calls that fail in a row before the chat counts as not reached: one may be a change of network.
const FAILED: u32 = 2;

/// Read the messages of `api` as reading `turn`, until another takes its place.
pub fn start(shared: &Arc<Shared>, api: Api, turn: u64, hold: Duration) {
    let shared = Arc::downgrade(shared);
    let _ = thread::Builder::new()
        .name("desk-messenger".to_owned())
        .spawn(move || run(&shared, &api, turn, hold));
}

fn run(shared: &Weak<Shared>, api: &Api, turn: u64, hold: Duration) {
    let mut failures = 0u32;
    let mut heard: Option<SystemTime> = None;
    loop {
        let Some(next) = next(shared, turn) else {
            return;
        };
        let told = api.updates(next, hold);
        // The desk is held only while an update is done, so dropping the host ends the thread.
        let Some(shared) = shared.upgrade().filter(|s| current(s, turn)) else {
            return;
        };
        match told {
            Ok(told) => {
                failures = 0;
                stands(&shared, None);
                let away = heard.is_some_and(|last| {
                    told.at
                        .duration_since(last)
                        .is_ok_and(|gap| gap > LATE + hold)
                });
                heard = Some(told.at);
                for update in told.result.as_array().into_iter().flatten() {
                    if !current(&shared, turn) {
                        return;
                    }
                    let Some(n) = number(update) else { continue };
                    {
                        let mut store = lock(&shared.store);
                        store.kept.next = n + 1;
                        store.save();
                    }
                    if let Some(query) = read(update).and_then(|u| shared.take(u, told.at, away)) {
                        Shared::answered(api, &query);
                    }
                }
            }
            Err(Fault::Token) => {
                stands(&shared, Some(MessengerProblem::Token));
                return;
            }
            Err(fault) => {
                failures = failures.saturating_add(1);
                if fault == Fault::Taken {
                    stands(&shared, Some(MessengerProblem::Taken));
                } else if failures >= FAILED {
                    stands(&shared, Some(MessengerProblem::Offline));
                }
                drop(shared);
                thread::sleep(wait(failures, fault));
            }
        }
    }
}

/// How long to wait after the `failures`th failed call in a row.
fn wait(failures: u32, fault: Fault) -> Duration {
    let doubled = FIRST_WAIT.saturating_mul(1 << failures.saturating_sub(1).min(6));
    let asked = match fault {
        Fault::Offline(Some(seconds)) => Duration::from_secs(seconds),
        _ => Duration::ZERO,
    };
    doubled.max(asked).min(LONGEST_WAIT)
}

fn current(shared: &Shared, turn: u64) -> bool {
    lock(&shared.reading).turn == turn
}

/// The update to ask for next, while this reading is the current one.
fn next(shared: &Weak<Shared>, turn: u64) -> Option<i64> {
    let shared = shared.upgrade()?;
    current(&shared, turn).then(|| lock(&shared.store).kept.next)
}

/// Keep how the reading stands, and tell the desk when that changed.
fn stands(shared: &Shared, problem: Option<MessengerProblem>) {
    let changed = {
        let mut reading = lock(&shared.reading);
        std::mem::replace(&mut reading.problem, problem) != problem
    };
    if changed {
        shared.desk.changed(false);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn waits_grow_to_a_minute_and_keep_what_the_messenger_asked() {
        let offline = Fault::Offline(None);
        let waits: Vec<u64> = (1..=9).map(|n| wait(n, offline).as_secs()).collect();
        assert_eq!(waits, [1, 2, 4, 8, 16, 32, 60, 60, 60]);
        assert_eq!(wait(1, Fault::Offline(Some(20))).as_secs(), 20);
        assert_eq!(wait(1, Fault::Offline(Some(900))).as_secs(), 60);
        assert_eq!(wait(u32::MAX, Fault::Taken).as_secs(), 60);
    }
}

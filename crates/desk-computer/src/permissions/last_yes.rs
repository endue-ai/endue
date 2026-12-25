//! The last yes of the system to a permission, taken for its answer for a while (ADR 0980).

use std::sync::{Mutex, PoisonError};
use std::time::{Duration, Instant};

/// How long a yes is good for. Whoever is past it when the person takes the permission back is
/// refused by the system itself, which hands out no picture and no title without it.
const LASTS: Duration = Duration::from_secs(30);

/// When the system last said yes. A no is never kept: the person may have just said otherwise.
#[derive(Debug, Default)]
pub(crate) struct LastYes(Mutex<Option<Instant>>);

impl LastYes {
    pub(crate) const fn new() -> Self {
        Self(Mutex::new(None))
    }

    /// Whether it is allowed at `now`: by the last yes, or else as `ask` says.
    pub(crate) fn or_ask(&self, now: Instant, ask: impl FnOnce() -> bool) -> bool {
        let said = || self.0.lock().unwrap_or_else(PoisonError::into_inner);
        if said().is_some_and(|yes| now.saturating_duration_since(yes) < LASTS) {
            return true;
        }
        // Nobody waits for this answer but who asks: two may ask at once.
        let yes = ask();
        *said() = yes.then_some(now);
        yes
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_yes_is_asked_for_once_and_again_when_it_is_old() {
        let (last, start) = (LastYes::new(), Instant::now());
        let mut asked = 0;
        let mut at = |after: Duration, answer: bool| {
            let said = last.or_ask(start + after, || {
                asked += 1;
                answer
            });
            (said, asked)
        };
        let second = Duration::from_secs(1);
        assert_eq!(at(Duration::ZERO, true), (true, 1));
        assert_eq!(at(second, false), (true, 1), "by the last one");
        assert_eq!(at(LASTS - second, false), (true, 1));
        assert_eq!(at(LASTS, true), (true, 2), "old by now");
        // It is as old as when it was said, not as when it was last gone by.
        assert_eq!(at(LASTS * 2 - second, false), (true, 2));
        assert_eq!(at(LASTS * 2, false), (false, 3), "taken back");
    }

    #[test]
    fn a_no_is_asked_again_every_time() {
        let (last, now) = (LastYes::default(), Instant::now());
        for _ in 0..3 {
            assert!(!last.or_ask(now, || false));
        }
        assert!(last.or_ask(now, || true), "the person just allowed it");
        assert!(last.or_ask(now, || unreachable!("it said yes")));
    }

    #[test]
    fn many_at_once_get_an_answer_each() {
        let (last, now) = (LastYes::new(), Instant::now());
        std::thread::scope(|scope| {
            for _ in 0..8 {
                scope.spawn(|| assert!(last.or_ask(now, || true)));
            }
        });
        assert!(last.or_ask(now, || unreachable!("it said yes")));
    }
}

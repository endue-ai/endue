//! A call's clock, as it shows on the screen: a call that was answered is one whose clock runs. A list
//! of earlier calls shows times too, which stand still, so what is read counts only once it moved.

use std::time::{Duration, Instant};

/// It runs from its first minute: a time of day that turns to its next minute is none.
const FIRST: u64 = 60;
/// How far it may run ahead of the time between two looks.
const SLACK: u64 = 2;

#[derive(Debug, Default)]
pub(crate) struct Clock {
    /// The seconds it showed last, and when they came.
    shown: Option<(u64, Instant)>,
    runs: bool,
}

impl Clock {
    /// The clocks on the screen now.
    pub(crate) fn see(&mut self, shown: &[u64], now: Instant) {
        if let Some((last, since)) = self.shown {
            let most = last + since.elapsed_to(now).as_secs() + SLACK;
            let next = shown.iter().find(|&&n| n > last && n <= most);
            if let Some(&n) = next {
                self.shown = Some((n, now));
                self.runs = true;
                return;
            }
            // It may be read wrong once, or covered: what it showed is kept for a while.
            if self.runs || shown.contains(&last) {
                return;
            }
        }
        self.shown = shown.iter().find(|&&n| n < FIRST).map(|&n| (n, now));
    }

    /// Somebody answered and the call goes on: it did not stand still for `still`.
    pub(crate) fn running(&self, now: Instant, still: Duration) -> bool {
        self.runs
            && self
                .shown
                .is_some_and(|(_, since)| since.elapsed_to(now) < still)
    }

    /// Whether it ever ran.
    pub(crate) fn ran(&self) -> bool {
        self.runs
    }
}

trait ElapsedTo {
    fn elapsed_to(&self, now: Instant) -> Duration;
}

impl ElapsedTo for Instant {
    fn elapsed_to(&self, now: Instant) -> Duration {
        now.saturating_duration_since(*self)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const STILL: Duration = Duration::from_secs(4);

    fn looks(looks: &[(u64, &[u64])]) -> (Clock, Instant) {
        let start = Instant::now();
        let mut clock = Clock::default();
        let mut now = start;
        for (ms, shown) in looks {
            now = start + Duration::from_millis(*ms);
            clock.see(shown, now);
        }
        (clock, now)
    }

    #[test]
    fn a_clock_that_moves_is_an_answered_call() {
        let (clock, now) = looks(&[(0, &[]), (400, &[0]), (800, &[0])]);
        assert!(!clock.running(now, STILL));
        let (clock, now) = looks(&[(0, &[]), (400, &[0]), (800, &[0]), (1200, &[1])]);
        assert!(clock.running(now, STILL));
    }

    #[test]
    fn times_in_a_list_of_calls_never_run() {
        let list: &[u64] = &[725, 551, 42];
        let (clock, now) = looks(&[(0, list), (5_000, list), (60_000, list)]);
        assert!(!clock.running(now, STILL) && !clock.ran());
        // A time of day that turns to its next minute, 12:05 to 12:06.
        let (clock, now) = looks(&[(0, &[725]), (400, &[726])]);
        assert!(!clock.running(now, STILL));
        // A new call on top of the list, whose clock runs.
        let (clock, now) = looks(&[(0, &[725]), (400, &[0, 725]), (1400, &[1, 725])]);
        assert!(clock.running(now, STILL));
    }

    #[test]
    fn a_misread_or_a_covered_clock_does_not_end_the_call_and_one_that_stands_does() {
        let start: [(u64, &[u64]); 2] = [(0, &[3]), (1000, &[4])];
        let (clock, now) = looks(&[start[0], start[1], (2000, &[]), (3000, &[50]), (4000, &[7])]);
        assert!(clock.running(now, STILL));
        let (clock, now) = looks(&[start[0], start[1], (3000, &[4]), (5100, &[4])]);
        assert!(!clock.running(now, STILL) && clock.ran());
        // Past an hour it runs on.
        let (clock, now) = looks(&[start[0], start[1], (61_000, &[64])]);
        assert!(clock.running(now, STILL));
    }
}

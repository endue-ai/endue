//! How long a turn waits for the person, over all its calls that ask: the time a command has to answer
//! in stands still meanwhile, and it is no part of how long the turn works (ADR 0893).

use std::time::{Duration, Instant};

#[derive(Debug, Default)]
pub(super) struct Clock {
    /// How many of the turn's calls ask now, and since when one does.
    asking: usize,
    since: Option<Instant>,
    /// What went by before.
    waited: Duration,
}

impl Clock {
    pub(super) fn asks(&mut self, now: Instant) {
        self.asking += 1;
        self.since.get_or_insert(now);
    }

    pub(super) fn answered(&mut self, now: Instant) {
        self.asking = self.asking.saturating_sub(1);
        if self.asking == 0 {
            self.waited = self.waited(now);
            self.since = None;
        }
    }

    pub(super) fn stands(&self) -> bool {
        self.asking > 0
    }

    pub(super) fn waited(&self, now: Instant) -> Duration {
        let open =
            (self.since).map_or(Duration::ZERO, |since| now.saturating_duration_since(since));
        self.waited + open
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn questions_beside_each_other_count_once() {
        let start = Instant::now();
        let at = |seconds| start + Duration::from_secs(seconds);
        let waited = |clock: &Clock, seconds| clock.waited(at(seconds)).as_secs();
        let mut clock = Clock::default();
        assert_eq!(waited(&clock, 5), 0);
        clock.asks(at(10));
        clock.asks(at(20));
        assert!(clock.stands());
        assert_eq!(waited(&clock, 25), 15);
        clock.answered(at(30));
        assert!(clock.stands(), "the other still asks");
        clock.answered(at(40));
        assert!(!clock.stands());
        assert_eq!(waited(&clock, 100), 30);
        clock.asks(at(100));
        assert_eq!(waited(&clock, 107), 37);
        clock.answered(at(110));
        // One answer too many changes nothing.
        clock.answered(at(120));
        assert_eq!(waited(&clock, 200), 40);
    }
}

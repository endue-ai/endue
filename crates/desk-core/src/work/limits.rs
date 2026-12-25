//! What one request may take in a folder (ADR 0893): the person's settings, within their bounds.

use std::ops::RangeInclusive;
use std::time::Duration;

use crate::conversation::Limits;
use crate::handler::Core;

/// How many calls one request makes in a folder unless told otherwise, and how many minutes it goes
/// on. The desk's settings `desk.eris.work-*` have the same.
const STEPS: u64 = 200;
const MINUTES: u64 = 60;

const STEPS_BOUNDS: RangeInclusive<u64> = 10..=1_000;
const MINUTES_BOUNDS: RangeInclusive<u64> = 5..=720;
/// The fewest tokens a limit of them is; none and 0 are no limit.
const TOKENS_LEAST: u64 = 10_000;

impl Core {
    /// What turn `turn` may take now.
    pub(crate) fn work_limits(&self, turn: &str) -> Limits {
        if !self.works(turn) {
            return Limits::default();
        }
        let steps = within(self.number_set("eris.work-steps"), STEPS, STEPS_BOUNDS);
        let minutes = within(
            self.number_set("eris.work-minutes"),
            MINUTES,
            MINUTES_BOUNDS,
        );
        let tokens = self.number_set("eris.work-tokens").filter(|n| *n > 0);
        Limits {
            steps: usize::try_from(steps).unwrap_or(usize::MAX),
            time: Some(Duration::from_secs(minutes * 60)),
            tokens: tokens.map(|n| n.max(TOKENS_LEAST)),
            work: true,
        }
    }

    fn number_set(&self, key: &str) -> Option<u64> {
        self.setting_in_force("desk", key)?.as_u64()
    }
}

fn within(set: Option<u64>, usual: u64, bounds: RangeInclusive<u64>) -> u64 {
    set.map_or(usual, |n| n.clamp(*bounds.start(), *bounds.end()))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_number_past_its_bounds_is_the_bound() {
        assert_eq!(within(None, STEPS, STEPS_BOUNDS), 200);
        assert_eq!(within(Some(0), STEPS, STEPS_BOUNDS), 10);
        assert_eq!(within(Some(75), STEPS, STEPS_BOUNDS), 75);
        assert_eq!(within(Some(u64::MAX), MINUTES, MINUTES_BOUNDS), 720);
    }
}

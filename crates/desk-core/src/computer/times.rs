//! How long acts take (ADR 0900): each act's own time, from its first event until its app settled,
//! without the wait for the person's hands, kept by method for this session, so a slow step shows
//! where it is slow. The person's card is not in it: it is answered before the act begins.

use std::collections::{BTreeMap, VecDeque};
use std::sync::Mutex;
use std::time::{Duration, Instant};

use desk_bridge::ComputerActTime;

/// The acts of one method kept, the oldest dropped first.
const KEPT: usize = 200;

/// A running act's clock, stopped while it waits for the person's hands.
#[derive(Debug)]
pub(super) struct Timer {
    ran: Duration,
    since: Option<Instant>,
}

impl Timer {
    pub(super) fn start() -> Self {
        Self {
            ran: Duration::ZERO,
            since: Some(Instant::now()),
        }
    }

    pub(super) fn pause(&mut self) {
        if let Some(since) = self.since.take() {
            self.ran += since.elapsed();
        }
    }

    pub(super) fn resume(&mut self) {
        self.since.get_or_insert_with(Instant::now);
    }

    /// How long it ran, in milliseconds.
    pub(super) fn ms(&self) -> u64 {
        let ran = self.ran + self.since.map(|since| since.elapsed()).unwrap_or_default();
        u64::try_from(ran.as_millis()).unwrap_or(u64::MAX)
    }
}

/// This session's acts by method, in milliseconds.
#[derive(Default)]
pub(crate) struct Times(Mutex<BTreeMap<&'static str, VecDeque<u64>>>);

impl Times {
    pub(super) fn add(&self, method: &'static str, ms: u64) {
        let mut all = self.0.lock().unwrap_or_else(|e| e.into_inner());
        let kept = all.entry(method).or_default();
        if kept.len() >= KEPT {
            kept.pop_front();
        }
        kept.push_back(ms);
    }

    /// Each method with its middle time and its slowest twentieth's.
    pub(super) fn told(&self) -> Vec<ComputerActTime> {
        let all = self.0.lock().unwrap_or_else(|e| e.into_inner());
        all.iter()
            .filter_map(|(method, kept)| {
                let mut sorted: Vec<u64> = kept.iter().copied().collect();
                sorted.sort_unstable();
                Some(ComputerActTime {
                    method: (*method).to_owned(),
                    count: u64::try_from(sorted.len()).ok()?,
                    middle: share(&sorted, 50)?,
                    slow: share(&sorted, 95)?,
                })
            })
            .collect()
    }
}

/// The value `percent` of the sorted ones are at or under.
fn share(sorted: &[u64], percent: usize) -> Option<u64> {
    let at = (sorted.len() * percent).div_ceil(100).max(1) - 1;
    sorted.get(at).copied()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_middle_and_the_slow_end_of_each_method() {
        let times = Times::default();
        assert!(times.told().is_empty());
        for ms in 1..=100 {
            times.add("computer.input.click", ms);
        }
        times.add("computer.ax.set", 7);
        let told = times.told();
        let click = told.iter().find(|t| t.method.ends_with("click")).unwrap();
        assert_eq!((click.count, click.middle, click.slow), (100, 50, 95));
        let set = told.iter().find(|t| t.method.ends_with("set")).unwrap();
        assert_eq!((set.count, set.middle, set.slow), (1, 7, 7));
        for _ in 0..KEPT {
            times.add("computer.input.click", 9);
        }
        let told = times.told();
        let click = told.iter().find(|t| t.method.ends_with("click")).unwrap();
        assert_eq!((click.count, click.slow), (200, 9), "old ones are dropped");
    }

    #[test]
    fn a_wait_for_the_person_is_not_the_acts_time() {
        let mut timer = Timer::start();
        timer.pause();
        let before = timer.ms();
        std::thread::sleep(Duration::from_millis(20));
        assert_eq!(timer.ms(), before);
        timer.pause();
        timer.resume();
        timer.resume();
        std::thread::sleep(Duration::from_millis(5));
        assert!(timer.ms() >= before + 5);
    }
}

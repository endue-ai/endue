//! How often one place in the code is heard. In any minute it writes at most three lines for one
//! subject, such as a surface, and at most thirty in all. The next line it writes says how many it
//! left out.

use std::collections::{HashMap, VecDeque};
use std::panic::Location;
use std::time::{Duration, Instant};

const FOR_ONE: usize = 3;
const IN_ALL: usize = 30;
const WITHIN: Duration = Duration::from_secs(60);

/// How much of a subject tells it from another, in characters.
const SUBJECT: usize = 200;

/// What each place wrote in the last minute. There are no more places than there are in the code,
/// and each keeps the times and subjects of `IN_ALL` lines at most.
#[derive(Default)]
pub(super) struct Limits(HashMap<&'static Location<'static>, Place>);

#[derive(Default)]
struct Place {
    written: VecDeque<(Instant, Option<String>)>,
    left_out: u64,
}

impl Limits {
    /// Whether `place` may write a line about `subject` at `now`: if so, how many it left out since
    /// its last.
    pub fn allow(
        &mut self,
        place: &'static Location<'static>,
        subject: Option<&str>,
        now: Instant,
    ) -> Option<u64> {
        let subject: Option<String> =
            subject.map(|subject| subject.chars().take(SUBJECT).collect());
        let place = self.0.entry(place).or_default();
        let old = |at: Instant| now.saturating_duration_since(at) >= WITHIN;
        while place.written.front().is_some_and(|(at, _)| old(*at)) {
            place.written.pop_front();
        }
        let same = place.written.iter().filter(|(_, said)| *said == subject);
        if place.written.len() >= IN_ALL || same.count() >= FOR_ONE {
            place.left_out += 1;
            return None;
        }
        place.written.push_back((now, subject));
        Some(std::mem::take(&mut place.left_out))
    }
}

//! When the window in front is read (ADR 0834): only once it has stayed in front for `SETTLE`, so
//! flicking through windows reads none of them and a page has loaded; at most once every `GAP`;
//! and the same window again only when the person's input came since its last read and `AGAIN`
//! has passed, or after `QUIET` where the computer cannot tell input's age. A new window, a new
//! title or another app is a change; a window left unchanged is never read twice in a row.

use std::time::{Duration, SystemTime};

/// How long a window stays in front before it is read.
pub(crate) const SETTLE: Duration = Duration::from_millis(1_500);
/// The least time between two reads.
pub(crate) const GAP: Duration = Duration::from_secs(5);
/// The least time before the same window is read again after the person's input.
pub(crate) const AGAIN: Duration = Duration::from_secs(20);
/// The same, where the computer cannot tell when input came.
pub(crate) const QUIET: Duration = Duration::from_secs(120);

/// The window in front, as the window list names it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct Key {
    pub(crate) pid: i32,
    pub(crate) window: Option<u32>,
    pub(crate) title: Option<String>,
}

/// The window in front and since when, and the last read.
#[derive(Debug, Default)]
pub(crate) struct Pace {
    front: Option<(Key, SystemTime)>,
    read: Option<(Key, SystemTime)>,
}

fn elapsed(since: SystemTime, now: SystemTime) -> Duration {
    now.duration_since(since).unwrap_or_default()
}

impl Pace {
    /// Whether `key`, in front at `now`, is due a read; `input` is how long ago the person's last
    /// input came, when the computer can tell.
    pub(crate) fn due(&mut self, key: &Key, now: SystemTime, input: Option<Duration>) -> bool {
        let since = match &self.front {
            Some((front, since)) if front == key => *since,
            _ => {
                self.front = Some((key.clone(), now));
                now
            }
        };
        if elapsed(since, now) < SETTLE {
            return false;
        }
        let Some((last, at)) = &self.read else {
            return true;
        };
        let gap = elapsed(*at, now);
        if gap < GAP {
            return false;
        }
        if last != key {
            return true;
        }
        match input {
            Some(age) => gap >= AGAIN && age < gap,
            None => gap >= QUIET,
        }
    }

    /// `key` was read at `now`.
    pub(crate) fn done(&mut self, key: Key, now: SystemTime) {
        self.read = Some((key, now));
    }

    /// Nothing that may be read is in front: the next window starts settling when it comes.
    pub(crate) fn away(&mut self) {
        self.front = None;
    }
}

#[cfg(test)]
mod tests {
    use std::time::UNIX_EPOCH;

    use super::*;

    fn key(window: u32, title: &str) -> Key {
        Key {
            pid: 7,
            window: Some(window),
            title: Some(title.to_owned()),
        }
    }

    fn at(ms: u64) -> SystemTime {
        UNIX_EPOCH + Duration::from_millis(1_800_000_000_000 + ms)
    }

    #[test]
    fn a_window_is_read_once_it_settles_and_again_only_after_input() {
        let mut pace = Pace::default();
        let docs = key(1, "Docs");
        assert!(!pace.due(&docs, at(0), None), "it just came to the front");
        assert!(pace.due(&docs, at(2_000), None));
        pace.done(docs.clone(), at(2_000));
        // No input since: never again soon.
        assert!(!pace.due(&docs, at(30_000), Some(Duration::from_secs(60))));
        // Input since, but too soon.
        assert!(!pace.due(&docs, at(10_000), Some(Duration::from_secs(1))));
        assert!(pace.due(&docs, at(30_000), Some(Duration::from_secs(1))));
        // Where input's age is unknown, only after the quiet time.
        assert!(!pace.due(&docs, at(60_000), None));
        assert!(pace.due(&docs, at(123_000), None));
    }

    #[test]
    fn another_window_is_read_after_the_gap() {
        let mut pace = Pace::default();
        let docs = key(1, "Docs");
        assert!(!pace.due(&docs, at(0), None));
        assert!(pace.due(&docs, at(2_000), None));
        pace.done(docs, at(2_000));
        let mail = key(2, "Inbox");
        assert!(
            !pace.due(&mail, at(3_000), None),
            "it just came to the front"
        );
        assert!(!pace.due(&mail, at(5_000), None), "within the gap");
        assert!(pace.due(&mail, at(7_000), None));
        // A new title in the same window is a change too.
        pace.done(mail, at(7_000));
        let renamed = key(2, "Inbox (1)");
        assert!(!pace.due(&renamed, at(8_000), None));
        assert!(pace.due(&renamed, at(12_500), None));
    }
}

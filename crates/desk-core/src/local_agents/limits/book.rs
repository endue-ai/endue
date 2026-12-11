//! One account's limit windows as its program stated them: per window the newest reading, and the
//! earlier ones of the hour before it as samples. A reading older than the newest only adds a
//! sample; one repeated (the same time) adds nothing, so a file read twice changes nothing.
//! Staleness is worked out when the windows are asked for, on the core's clock.

use desk_bridge::{LimitCredits, LimitSample, LimitSource, LimitStaleReason, LimitWindow};
use serde::{Deserialize, Serialize};

/// How long a reading stays fresh while the account's sessions go on, in seconds.
pub(crate) const FRESH: i64 = 15 * 60;
/// How far back samples reach, in seconds.
const HOUR: i64 = 3600;
/// The most samples a window keeps.
const SAMPLES_MAX: usize = 120;

/// One window as a program stated it at `at` (seconds).
#[derive(Debug, Clone, PartialEq)]
pub(crate) struct Reading {
    pub(crate) id: String,
    pub(crate) label: String,
    /// From 0 to 100.
    pub(crate) used: f64,
    pub(crate) minutes: Option<u64>,
    pub(crate) resets: Option<i64>,
    pub(crate) at: i64,
}

/// The credits a program stated beside its windows, at `at`.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub(crate) struct Credits {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub(crate) balance: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub(crate) unlimited: Option<bool>,
    pub(crate) at: i64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
struct Window {
    id: String,
    label: String,
    used: f64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    minutes: Option<u64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    resets: Option<i64>,
    at: i64,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    samples: Vec<(i64, f64)>,
}

impl Window {
    fn of(r: Reading) -> Self {
        Self {
            id: r.id,
            label: r.label,
            used: r.used,
            minutes: r.minutes,
            resets: r.resets,
            at: r.at,
            samples: Vec::new(),
        }
    }

    /// Samples within the hour before the newest reading, oldest first, at most `SAMPLES_MAX`.
    fn prune(&mut self) {
        let from = self.at - HOUR;
        self.samples.retain(|(at, _)| *at >= from && *at < self.at);
        self.samples.sort_by_key(|(at, _)| *at);
        self.samples.dedup_by_key(|(at, _)| *at);
        let over = self.samples.len().saturating_sub(SAMPLES_MAX);
        self.samples.drain(..over);
    }
}

/// One account's windows and credits.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub(crate) struct Book {
    #[serde(default)]
    windows: Vec<Window>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    credits: Option<Credits>,
}

fn differs(a: f64, b: f64) -> bool {
    (a - b).abs() > 1e-9
}

impl Book {
    /// Take in a reading; whether a window changed: a new window, or its percent, length, reset or
    /// label moved. A newer reading that states the window as it was changes nothing.
    pub(crate) fn take(&mut self, r: Reading) -> bool {
        let Some(w) = self.windows.iter_mut().find(|w| w.id == r.id) else {
            self.windows.push(Window::of(r));
            return true;
        };
        if r.at > w.at {
            let moved = differs(w.used, r.used)
                || w.minutes != r.minutes
                || w.resets != r.resets
                || w.label != r.label;
            w.samples.push((w.at, w.used));
            let samples = std::mem::take(&mut w.samples);
            *w = Window::of(r);
            w.samples = samples;
            w.prune();
            moved
        } else {
            if r.at < w.at && !w.samples.iter().any(|(at, _)| *at == r.at) {
                w.samples.push((r.at, r.used));
                w.prune();
            }
            false
        }
    }

    /// Take in the credits stated at `credits.at`; whether they changed.
    pub(crate) fn take_credits(&mut self, credits: Credits) -> bool {
        match &self.credits {
            Some(known) if known.at >= credits.at => false,
            Some(known) => {
                let moved =
                    known.balance != credits.balance || known.unlimited != credits.unlimited;
                self.credits = Some(credits);
                moved
            }
            None => {
                self.credits = Some(credits);
                true
            }
        }
    }

    /// The credits as last stated.
    pub(crate) fn credits(&self) -> Option<LimitCredits> {
        let c = self.credits.as_ref()?;
        (c.balance.is_some() || c.unlimited.is_some()).then(|| LimitCredits {
            balance: c.balance.clone(),
            unlimited: c.unlimited,
        })
    }

    /// The windows as of `now`, newest readings first by id order kept: stale by `aged` when the
    /// reading is older than `FRESH` and the account was `active` since, by `reset` when its reset
    /// time has passed. Samples are the readings of the hour before `now`.
    pub(crate) fn windows(
        &self,
        source: LimitSource,
        active: Option<i64>,
        now: i64,
    ) -> Vec<LimitWindow> {
        self.windows
            .iter()
            .map(|w| {
                let reason = if w.resets.is_some_and(|r| r <= now) {
                    Some(LimitStaleReason::Reset)
                } else if now - w.at > FRESH && active.is_some_and(|a| a > w.at) {
                    Some(LimitStaleReason::Aged)
                } else {
                    None
                };
                let samples: Vec<LimitSample> = w
                    .samples
                    .iter()
                    .filter(|(at, _)| *at >= now - HOUR)
                    .map(|(at, used)| LimitSample {
                        at: time(*at),
                        used_percent: *used,
                    })
                    .collect();
                LimitWindow {
                    id: w.id.clone(),
                    label: w.label.clone(),
                    used_percent: w.used,
                    window_minutes: w.minutes,
                    resets_at: w.resets.map(time),
                    as_of: time(w.at),
                    source,
                    stale: reason.is_some(),
                    stale_reason: reason,
                    samples: (!samples.is_empty()).then_some(samples),
                }
            })
            .collect()
    }

    /// The window a run ran into, with its reset time: `hint` when the book has it, else the
    /// fullest window of the newest reading. None with no window.
    pub(crate) fn hit(&self, hint: Option<&str>) -> Option<(String, Option<i64>)> {
        let named = hint.and_then(|id| self.windows.iter().find(|w| w.id == id));
        let window = named.or_else(|| {
            let newest = self.windows.iter().map(|w| w.at).max()?;
            self.windows
                .iter()
                .filter(|w| w.at == newest)
                .max_by(|a, b| a.used.total_cmp(&b.used))
        })?;
        Some((window.id.clone(), window.resets))
    }
}

/// Seconds as an RFC 3339 time; a time before 1970 reads as 1970.
pub(crate) fn time(seconds: i64) -> String {
    crate::time::rfc3339(u64::try_from(seconds).unwrap_or(0))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn reading(at: i64, used: f64) -> Reading {
        Reading {
            id: "primary".to_owned(),
            label: "5-hour limit".to_owned(),
            used,
            minutes: Some(300),
            resets: Some(100_000),
            at,
        }
    }

    #[test]
    fn the_newest_reading_wins_and_older_ones_are_samples() {
        let mut book = Book::default();
        assert!(book.take(reading(1_000, 10.0)));
        assert!(book.take(reading(2_000, 20.0)));
        assert!(!book.take(reading(2_000, 20.0)), "the same reading again");
        assert!(
            !book.take(reading(1_500, 15.0)),
            "an older one only adds a sample"
        );
        assert!(
            !book.take(reading(3_000, 20.0)),
            "a newer one stating it as it was"
        );
        let windows = book.windows(LimitSource::Session, None, 3_100);
        assert_eq!(windows[0].used_percent, 20.0);
        let at: Vec<&str> = windows[0]
            .samples
            .iter()
            .flatten()
            .map(|s| s.at.as_str())
            .collect();
        assert_eq!(at.len(), 3);
        assert_eq!(book.hit(None), Some(("primary".to_owned(), Some(100_000))));
    }
}

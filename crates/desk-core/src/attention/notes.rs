//! Timing notes (ADR 0632): the moments the person said she should not have spoken first in. A
//! moment is the app in front and the signals that held; `Moments` keeps the last two minutes of
//! them, so a note names the moment she spoke in rather than now. A noted moment holds her again
//! (`asked`) when its app is in front and its signals hold; a note whose app was not known holds
//! only by its signals, and only when it has some.

use std::collections::VecDeque;
use std::time::{Duration, SystemTime};

use desk_bridge::AttentionSignal as S;

/// How far back a note can name the moment she spoke in.
pub(crate) const HISTORY: Duration = Duration::from_secs(120);

/// The signals a moment keeps: those that tell the room, not idle or asked themselves.
pub(crate) fn kept(active: &[S]) -> Vec<S> {
    (active.iter())
        .filter(|s| !matches!(s, S::Idle | S::Asked))
        .copied()
        .collect()
}

/// One moment: what was in front and what held.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct Moment {
    pub(crate) app: Option<String>,
    pub(crate) signals: Vec<S>,
}

/// The moments of the last two minutes, each from the reading it began at.
#[derive(Debug, Default)]
pub(crate) struct Moments {
    seen: VecDeque<(SystemTime, Moment)>,
}

impl Moments {
    /// Take the moment read at `now`; it begins only when it differs from the one before.
    pub(crate) fn take(&mut self, now: SystemTime, moment: Moment) {
        if self.seen.back().is_none_or(|(_, last)| *last != moment) {
            self.seen.push_back((now, moment));
        }
        // Keep the moment that was in force two minutes ago, and what came after it.
        let since = now.checked_sub(HISTORY).unwrap_or(SystemTime::UNIX_EPOCH);
        while self.seen.get(1).is_some_and(|(at, _)| *at <= since) {
            self.seen.pop_front();
        }
    }

    /// The moment in force at `at`: the last that began by then, else the oldest kept.
    pub(crate) fn at(&self, at: SystemTime) -> Option<&Moment> {
        (self.seen.iter().rev())
            .find(|(began, _)| *began <= at)
            .or_else(|| self.seen.front())
            .map(|(_, moment)| moment)
    }
}

/// Whether a noted moment is here again: `front` in front and `holding` the signals that hold.
pub(crate) fn asked(notes: &[Moment], front: Option<&str>, holding: &[S]) -> bool {
    notes.iter().any(|note| {
        let signals = note.signals.iter().all(|s| holding.contains(s));
        match note.app.as_deref() {
            Some(app) => front == Some(app) && signals,
            None => !note.signals.is_empty() && signals,
        }
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn moment(app: Option<&str>, signals: &[S]) -> Moment {
        Moment {
            app: app.map(str::to_owned),
            signals: signals.to_vec(),
        }
    }

    #[test]
    fn a_moment_is_found_by_when_it_began() {
        let t = |s| SystemTime::UNIX_EPOCH + Duration::from_secs(s);
        let mut moments = Moments::default();
        moments.take(t(1000), moment(Some("Safari"), &[]));
        moments.take(t(1001), moment(Some("Safari"), &[]));
        moments.take(t(1010), moment(Some("Mail"), &[S::Typing]));
        assert_eq!(moments.at(t(1005)), Some(&moment(Some("Safari"), &[])));
        assert_eq!(
            moments.at(t(1010)),
            Some(&moment(Some("Mail"), &[S::Typing]))
        );
        assert_eq!(moments.at(t(10)), Some(&moment(Some("Safari"), &[])));
        moments.take(t(1200), moment(Some("Notes"), &[]));
        // Safari ended more than two minutes ago; Mail was in force then.
        assert_eq!(
            moments.at(t(1005)),
            Some(&moment(Some("Mail"), &[S::Typing]))
        );
    }

    #[test]
    fn a_note_holds_by_its_app_and_its_signals() {
        let notes = [moment(Some("Xcode"), &[S::Typing]), moment(None, &[])];
        assert!(asked(&notes, Some("Xcode"), &[S::Typing, S::Speaking]));
        assert!(!asked(&notes, Some("Xcode"), &[]));
        assert!(!asked(&notes, Some("Mail"), &[S::Typing]));
        assert!(asked(&[moment(None, &[S::Meeting])], None, &[S::Meeting]));
        assert_eq!(kept(&[S::Idle, S::Typing, S::Asked]), vec![S::Typing]);
    }
}

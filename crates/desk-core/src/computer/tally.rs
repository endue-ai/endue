//! How agents' acts went in each app (ADR 0900), counted while the desk runs: no window made for a
//! test tells how often an act works in the apps a person uses. One that went out changed what the
//! app shows, changed nothing, or could not be told; one kept back found something else where the
//! agent saw its own. What the desk refuses by its rules, a stop and a no are none of these.

use std::sync::Mutex;

use desk_bridge::{BridgeError, ComputerAppActs, ComputerOutcome, ErrorCode};
use desk_computer::apps::App;

use super::outcome::Outcome;
use crate::handler::Core;

/// The apps counted, the one longest unused dropped first.
const KEPT: usize = 40;

/// Each app's counts, the one used last at the end.
#[derive(Default)]
pub(crate) struct Tally(Mutex<Vec<ComputerAppActs>>);

impl Tally {
    /// An act in `app` ended: what it came to where that was looked at, or why it failed.
    fn ended(&self, app: &str, end: Result<Option<ComputerOutcome>, ErrorCode>) {
        self.count(app, |acts| {
            let more = match end {
                Err(ErrorCode::NotFound) => &mut acts.kept_back,
                Err(ErrorCode::Cancelled | ErrorCode::PermissionDenied) => return false,
                Err(_) => &mut acts.failed,
                Ok(came_to) => {
                    match came_to {
                        Some(ComputerOutcome::Changed) => acts.changed += 1,
                        Some(ComputerOutcome::Same) => acts.same += 1,
                        Some(ComputerOutcome::Unsure) | None => {}
                    }
                    &mut acts.sent
                }
            };
            *more += 1;
            true
        });
    }

    /// The person was asked before an act in `app`, and answered.
    pub(super) fn asked(&self, app: &str, allowed: bool) {
        self.count(app, |acts| {
            acts.asked += 1;
            acts.allowed += u64::from(allowed);
            true
        });
    }

    /// Change `app`'s counts with `add`, which says whether it counted anything.
    fn count(&self, app: &str, add: impl FnOnce(&mut ComputerAppActs) -> bool) {
        if app.is_empty() {
            return;
        }
        let mut all = self.0.lock().unwrap_or_else(|e| e.into_inner());
        let at = all.iter().position(|acts| acts.app == app);
        let mut acts = at.map_or_else(|| none(app), |at| all[at].clone());
        if !add(&mut acts) {
            return;
        }
        if let Some(at) = at {
            all.remove(at);
        }
        all.push(acts);
        let extra = all.len().saturating_sub(KEPT);
        all.drain(..extra);
    }

    /// Each app, the one used last first.
    pub(super) fn told(&self) -> Vec<ComputerAppActs> {
        let all = self.0.lock().unwrap_or_else(|e| e.into_inner());
        all.iter().rev().cloned().collect()
    }
}

fn none(app: &str) -> ComputerAppActs {
    ComputerAppActs {
        app: app.to_owned(),
        sent: 0,
        changed: 0,
        same: 0,
        kept_back: 0,
        failed: 0,
        asked: 0,
        allowed: 0,
    }
}

impl Core {
    /// An agent's act in `app` ended, with what it came to or an error.
    pub(super) fn went(&self, app: Option<&App>, end: Result<Option<&Outcome>, &BridgeError>) {
        if let Some(app) = app {
            let came_to = end.map(|came_to| came_to.map(|came_to| came_to.seen));
            let tally = &self.computer.tally;
            tally.ended(&app.name, came_to.map_err(|failed| failed.code));
        }
    }
}

#[cfg(test)]
mod tests {
    use ComputerOutcome::{Changed, Same, Unsure};

    use super::*;

    #[test]
    fn acts_are_told_apart_by_what_they_came_to() {
        let tally = Tally::default();
        for end in [
            Ok(Some(Changed)),
            Ok(Some(Changed)),
            Ok(Some(Same)),
            Ok(Some(Unsure)),
            Ok(None),
            Err(ErrorCode::NotFound),
            Err(ErrorCode::Internal),
            Err(ErrorCode::Unsupported),
        ] {
            tally.ended("카카오톡", end);
        }
        tally.asked("카카오톡", true);
        tally.asked("카카오톡", false);
        let told = tally.told();
        let [talk] = told.as_slice() else {
            panic!("one app: {told:?}");
        };
        assert_eq!((talk.sent, talk.changed, talk.same), (5, 2, 1));
        assert_eq!((talk.kept_back, talk.failed), (1, 2));
        assert_eq!((talk.asked, talk.allowed), (2, 1));
    }

    #[test]
    fn a_stop_a_no_and_a_rule_count_for_nothing() {
        let tally = Tally::default();
        tally.ended("Notes", Err(ErrorCode::Cancelled));
        tally.ended("Notes", Err(ErrorCode::PermissionDenied));
        tally.ended("", Ok(Some(Changed)));
        assert!(tally.told().is_empty(), "nor do they bring an app in");
        tally.ended("Notes", Ok(Some(Changed)));
        tally.ended("Mail", Ok(Some(Changed)));
        tally.ended("Notes", Err(ErrorCode::Cancelled));
        assert_eq!(tally.told()[0].app, "Mail");
    }

    #[test]
    fn the_app_used_last_comes_first_and_the_longest_unused_goes() {
        let tally = Tally::default();
        for n in 0..KEPT {
            tally.ended(&format!("app {n}"), Ok(Some(Changed)));
        }
        tally.ended("app 0", Ok(Some(Same)));
        tally.ended("one more", Ok(None));
        let told = tally.told();
        assert_eq!(told.len(), KEPT);
        assert_eq!((told[0].app.as_str(), told[0].sent), ("one more", 1));
        assert_eq!((told[1].app.as_str(), told[1].sent), ("app 0", 2));
        assert!(told.iter().all(|acts| acts.app != "app 1"));
    }
}

//! What nobody sees of the desktop in front, for the live budget (#932, ADR 0453): the apps none
//! of whose content is in sight, covered by the windows above them or off the screen. A title bar
//! alone in sight keeps no app in sight; the window with the keys is always in sight. The budget
//! counts these out of sight, so past it they sleep. Their surfaces paint on: the window manager
//! hides those of a window wholly covered, as ever, and one whose title bar shows would paint its
//! tiles anew when uncovered, during a sway as well, for little the GPU holds less.
//!
//! An app counts out of sight only once the compositor has a picture of its surface, and after its
//! content has been out of sight a while: a window that never painted is never put to sleep, and a
//! start's windows lie over each other while their apps open the session's files. While a window
//! is held or glides, nothing goes out of sight: only what comes into sight changes, at once.

use std::collections::{BTreeMap, BTreeSet};
use std::time::Instant;

use desk_wm::Plan;
use desk_wm::host::{intersect, subtract};

use super::Hosted;

/// How long an app's content is out of sight before the budget counts it so.
pub const HIDE_AFTER_MS: f64 = 5_000.0;

/// The apps nobody sees.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Unseen {
    pub apps: BTreeSet<String>,
}

/// The apps the budget counts out of sight, and what decides it.
#[derive(Debug, Default)]
pub struct Sight {
    /// The apps nobody sees, pictured and out of sight long enough.
    pub apps: BTreeSet<String>,
    /// When each app's content went out of sight, in the hosted desk's milliseconds.
    since: BTreeMap<String, f64>,
    /// The app surfaces the compositor has a picture of.
    pictured: BTreeSet<String>,
    /// When one out of sight has been so long enough.
    due: Option<f64>,
}

impl Sight {
    /// When to look again, in the hosted desk's milliseconds.
    pub fn due(&self) -> Option<f64> {
        self.due
    }
}

impl Unseen {
    /// What `plan` shows nothing of.
    pub fn of(plan: &Plan) -> Unseen {
        let screen = desk_wm::Rect::new(0.0, 0.0, plan.screen.w, plan.screen.h);
        let mut unseen = Unseen::default();
        let mut seen = BTreeSet::new();
        for (i, window) in plan.windows.iter().enumerate() {
            let above: Vec<desk_wm::Rect> =
                plan.windows[i + 1..].iter().map(|w| w.seen()).collect();
            let open = |r| {
                window.focused
                    || intersect(r, screen).is_some_and(|r| !subtract(r, &above).is_empty())
            };
            for pane in &window.panes {
                let Some(app) = &pane.app else { continue };
                // Where the canvas's zoom draws it (ADR 0550).
                if open(window.on_screen(pane.body)) {
                    seen.insert(app.clone());
                } else {
                    unseen.apps.insert(app.clone());
                }
            }
        }
        // A window out of the canvas is in sight in an OS window of its own (#235).
        seen.extend(plan.out.iter().flat_map(|w| w.apps.iter().cloned()));
        unseen.apps.retain(|app| !seen.contains(app));
        unseen
    }

    /// What of this is still unseen in `now`: nothing else goes out of sight.
    pub fn within(&self, now: &Unseen) -> Unseen {
        Unseen {
            apps: self.apps.intersection(&now.apps).cloned().collect(),
        }
    }
}

impl Hosted {
    /// The surfaces the compositor has a picture of now (`composed.rs`): true when an app's
    /// surface has its first, which may let the budget count it out of sight.
    pub fn pictured(&mut self, surfaces: impl IntoIterator<Item = String>) -> bool {
        let docs = &self.docs;
        let mut now: BTreeSet<String> = surfaces.into_iter().collect();
        now.retain(|s| docs.iter().any(|d| &d.surface == s));
        let new = now.iter().any(|s| !self.unseen.pictured.contains(s));
        self.unseen.pictured = now;
        new
    }

    /// Look again at what nobody sees: at rest what the plan shows nothing of, pictured and out of
    /// sight `HIDE_AFTER_MS`; while a window is held or glides only less; nothing while the spread
    /// shows every window.
    pub(super) fn follow_unseen(&mut self, now: Instant) {
        let ms = now.duration_since(self.origin).as_secs_f64() * 1000.0;
        let out = match &self.plan {
            Some(plan) if !self.spreading => Unseen::of(plan).apps,
            _ => BTreeSet::new(),
        };
        let held = self.report.as_ref().is_some_and(|r| r.held.is_some());
        let resting = !self.moving && !held && self.on_their_way.is_empty();
        let (docs, sight) = (&self.docs, &mut self.unseen);
        sight.since.retain(|app, _| out.contains(app));
        for app in out {
            sight.since.entry(app).or_insert(ms);
        }
        let pictured =
            |app: &str| (docs.iter()).any(|d| d.app == app && sight.pictured.contains(&d.surface));
        let ripe = Unseen {
            apps: (sight.since.iter())
                .filter(|(app, at)| ms - **at >= HIDE_AFTER_MS && pictured(app))
                .map(|(app, _)| app.clone())
                .collect(),
        };
        sight.due = (sight.since.values())
            .map(|at| at + HIDE_AFTER_MS)
            .filter(|due| *due > ms)
            .reduce(f64::min);
        let was = Unseen {
            apps: std::mem::take(&mut sight.apps),
        };
        sight.apps = if resting { ripe } else { was.within(&ripe) }.apps;
    }
}

#[cfg(test)]
#[path = "hosted_unseen_tests.rs"]
mod tests;

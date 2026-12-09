//! What nobody sees of the desktop in front (#932, ADR 0453): the apps none of whose content is in
//! sight, covered by the windows above them or off the screen, whose surfaces stop painting and
//! which the live budget counts out of sight. A title bar alone in sight keeps no app in sight; the
//! window with the keys is always in sight. A window's own page is not hidden for this: one hidden
//! and shown again may never paint again (`steps.rs`). The compositor keeps each surface's last
//! picture, so one that comes into sight is drawn at once. While a window is held or glides,
//! nothing goes out of sight: only what comes into sight changes, at once.

use std::collections::BTreeSet;

use desk_wm::Plan;
use desk_wm::host::{intersect, subtract};

use super::Hosted;

/// The apps nobody sees.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Unseen {
    pub apps: BTreeSet<String>,
}

impl Unseen {
    /// What `plan` shows nothing of.
    pub fn of(plan: &Plan) -> Unseen {
        let screen = desk_wm::Rect::new(0.0, 0.0, plan.screen.w, plan.screen.h);
        let mut unseen = Unseen::default();
        let mut seen = BTreeSet::new();
        for (i, window) in plan.windows.iter().enumerate() {
            let above: Vec<desk_wm::Rect> = plan.windows[i + 1..].iter().map(|w| w.rect).collect();
            let open = |r| {
                window.focused
                    || intersect(r, screen).is_some_and(|r| !subtract(r, &above).is_empty())
            };
            for pane in &window.panes {
                let Some(app) = &pane.app else { continue };
                if open(pane.body) {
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
    /// Look again at what nobody sees: at rest what the plan shows nothing of, while a window is
    /// held or glides only less, and nothing while the spread shows every window.
    pub(super) fn follow_unseen(&mut self) {
        let now = match &self.plan {
            Some(plan) if !self.spreading => Unseen::of(plan),
            _ => Unseen::default(),
        };
        let held = self.report.as_ref().is_some_and(|r| r.held.is_some());
        let resting = !self.moving && !held && self.on_their_way.is_empty();
        self.unseen = if resting {
            now
        } else {
            self.unseen.within(&now)
        };
    }
}

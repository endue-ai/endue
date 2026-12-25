//! What the page's picture shows of the hosted windows (`desk_wm::PageShown`): the page's DOM lays a
//! window out a frame or two before its texture shows it there, so each plan takes a window's
//! parts from where the picture shows it, sends the pointer on them to where the DOM has it, draws
//! none of a window the picture does not show yet, and never draws above the windows what the
//! picture still shows of one gone. The page's paints, with their damage, move the picture on.
//! A window drawn from its own page (ADR 0201) waits for none of this: the desk's page draws
//! nothing of it, so it is where its DOM has it, and its own picture's size decides what of the
//! window is drawn (#252, `draw::sampled`).

use std::collections::{BTreeMap, BTreeSet};
use std::time::Instant;

use desk_wm::{Desk, Laid, PageShown, Places, Rect};

use super::super::report::DeskReport;
use super::{Hosted, Outcome};

/// The places to plan from: each window drawn at `drawn` (where the window manager has it ahead of
/// the page), its parts taken from where `painted` says the picture shows it, the pointer on them
/// sent to where the DOM lays it out (`laid`), which waits in `painted` for its paint; the windows
/// with a page of their own (`own`) are where the DOM has them at once.
pub(super) fn places(
    painted: &mut PageShown,
    (desk, report): (&Desk, &DeskReport),
    drawn: BTreeMap<String, Rect>,
    laid: BTreeMap<String, Rect>,
    own: &BTreeSet<String>,
    now_ms: f64,
) -> Places {
    let (vw, vh) = (report.width, report.height);
    let dom = Places {
        drawn: drawn.clone(),
        page: laid.clone(),
        ..Places::default()
    };
    // What the page draws of each window where its DOM has it.
    let first = desk.host_plan_at(vw, vh, report.top, report, &dom);
    let layout: BTreeMap<String, Laid> = (first.windows.iter())
        .filter(|w| laid.contains_key(&w.id) && !own.contains(&w.id))
        .map(|w| {
            let parts = w.page_parts.iter().map(|(src, _)| *src).collect();
            (
                w.id.clone(),
                Laid {
                    rect: w.page,
                    parts,
                },
            )
        })
        .collect();
    painted.laid(&layout, Rect::new(0.0, 0.0, vw, vh), now_ms);
    let mut places = Places {
        drawn,
        heard: laid,
        stale: painted.stale(),
        own: own.clone(),
        ..Places::default()
    };
    for w in &first.windows {
        if own.contains(&w.id) {
            places.page.insert(w.id.clone(), w.page);
            continue;
        }
        match painted.rect(&w.id) {
            Some(shown) => {
                places.page.insert(w.id.clone(), shown);
            }
            None => {
                places.unpainted.insert(w.id.clone());
            }
        }
    }
    places
}

impl Hosted {
    /// The page painted, `damage` its damage in CSS pixels: a window it shows where its DOM has it
    /// now is drawn from there.
    pub fn page_painted(&mut self, damage: &[Rect], now: Instant) -> Outcome {
        if self.painted.painted(damage, self.real_ms(now)) {
            self.restaged = true;
            return self.replan(now);
        }
        Outcome::default()
    }

    /// The windows drawn from their own page in the last scene (ADR 0201): no paint of the desk's
    /// page decides where they are (#252), and the desk's page draws nothing of them. Whether the
    /// set changed: the plan is then made again, since what the system layer leaves to the
    /// windows follows it (`Places::own`).
    pub fn own_pages(&mut self, own: BTreeSet<String>) -> bool {
        let changed = self.own_pages != own;
        self.own_pages = own;
        changed
    }

    /// Keep using the compositor's frame after an edge snap's last animation step, while
    /// paints catch up. A subsequent resize of the app goes back to paint-driven sizing.
    pub(super) fn follow_snaps(&mut self, plan: &desk_wm::Plan) {
        if self
            .plan
            .as_ref()
            .is_some_and(|last| last.screen != plan.screen)
        {
            self.snapped.clear();
        }
        self.snapped.retain(|id, fill| {
            plan.window(id).is_some_and(|w| w.fill == Some(*fill))
                && self.wm.held() != Some(id.as_str())
        });
        for w in &plan.windows {
            if let Some(fill) = w.fill.filter(|fill| *fill != desk_wm::Fill::Full)
                && self.wm.gliding(&w.id)
            {
                self.snapped.insert(w.id.clone(), fill);
            }
        }
    }

    pub(in crate::compositor_window) fn follows_snap(&self, window: &desk_wm::HostWindow) -> bool {
        self.snapped
            .get(&window.id)
            .is_some_and(|&fill| window.fill == Some(fill))
    }

    /// The scene is laid out from the plan now: each window's anchor follows from where the last
    /// layout had it (`draw_anchor.rs`).
    pub fn follow_anchors(&mut self) {
        if let Some(plan) = &self.plan {
            self.anchors.follow(plan);
        }
    }

    /// The corner window `id`'s picture is drawn from while it is another size than the window.
    pub fn anchor(&self, id: &str) -> super::super::draw::anchor::Anchor {
        self.anchors.of(id)
    }

    /// Whether what the page's picture shows changed since the last ask: the scene is drawn again.
    pub fn take_restaged(&mut self) -> bool {
        std::mem::take(&mut self.restaged)
    }

    /// The page has been quiet long enough at `now` to have painted what it laid out.
    pub(super) fn settle_picture(&mut self, now: Instant) -> bool {
        let settled = self.painted.settle(self.real_ms(now));
        self.restaged |= settled;
        settled
    }

    /// When the picture counts as painted though no paint showed it.
    pub(super) fn picture_due(&self) -> Option<f64> {
        self.painted.due()
    }
}

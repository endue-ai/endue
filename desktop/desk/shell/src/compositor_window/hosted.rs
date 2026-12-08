//! The windows the compositor hosts (#81, ADR 0151): `desk-wm`'s window manager
//! (`interact::Wm`, ADR 0153), which holds the desk (#83), changes it on the compositor's input and
//! on the runtime's edits and publishes it whole; its plan for the desktop in front with the
//! windows a gesture holds or that glide, the live budget and the surfaces' lifecycle. Each report
//! from the page, and each change of the window manager's, gives a new plan; the budget decides
//! who keeps a renderer from it, and the runtime hears that set (`desk://compositor-live`) and
//! carries it out: it asks a window for its `desk:state`, takes its frame away and puts it back
//! (ADR 0156). The surfaces follow the frames the runtime reports, never where a frame sits in the
//! page, so nothing loads again when a window is split, put away or shown on another desktop.

use std::collections::{BTreeMap, BTreeSet};
use std::time::Instant;

use desk_bridge::ThemeContrast;
use desk_compositor::{ChromeTheme, Tokens};
use desk_core::TokenTable;
use desk_wm::interact::{Motion, Out, Wm};
use desk_wm::{FrameDoc, FrameState, LiveBudget, PageShown, Plan, Rect, Seat, Step, Surfaces};

use super::report::{DeskReport, FrameReport, Layer};

/// What a look at the desk calls for.
#[derive(Debug, Default, PartialEq)]
pub struct Outcome {
    pub steps: Vec<Step>,
    /// The windows that keep a renderer, when the set changed: for the runtime.
    pub live: Option<Vec<String>>,
    /// What the window manager calls for: the runtime's and the page's.
    pub wm: Vec<Out>,
}

/// The chrome's look from the core's token table (ADR 0146). More contrast takes its blur away;
/// less motion does not, as a blur has none of its own (ADR 0426).
pub fn look(table: &TokenTable) -> ChromeTheme {
    let tokens: Tokens = (table.tokens.iter())
        .map(|(k, v)| (k.clone(), v.clone()))
        .collect();
    let mut theme = ChromeTheme::from_tokens(&tokens);
    if table.contrast == ThemeContrast::High {
        theme.blur = 0.0;
    }
    theme
}

/// The window manager's motion from the core's token table: the glides and the snap preview.
pub fn motion(table: &TokenTable) -> Motion {
    Motion::from_tokens(|name| table.tokens.get(name).cloned(), table.reduced_motion)
}

/// The hosted desk.
pub struct Hosted {
    report: Option<DeskReport>,
    plan: Option<Plan>,
    budget: LiveBudget,
    surfaces: Surfaces,
    docs: Vec<FrameDoc>,
    scale: f64,
    occluded: bool,
    sent: Option<Vec<String>>,
    next: Option<f64>,
    origin: Instant,
    /// The window manager (#80).
    pub wm: Wm,
    /// The snap preview and the window it lies under, as last planned.
    preview: Option<(Rect, String)>,
    /// Something glides: plan again each frame.
    moving: bool,
    /// The windows drawn elsewhere than they rest (held, gliding): filtered, not on whole pixels.
    on_their_way: BTreeSet<String>,
    /// The spread is open: every window of the desktop in front is in sight on its card (#54).
    spreading: bool,
    /// The window manager's clock held at this many milliseconds, by a check (`compositor_clock`).
    held_clock: Option<f64>,
    /// Where the page's picture shows each window, as its paints say: its parts are taken from
    /// there, not from where its DOM has it a frame or two before the picture does.
    painted: PageShown,
    /// What the picture shows changed since the window last drew: draw again.
    restaged: bool,
    /// The windows drawn from their own page, which the page's picture does not place (#252).
    own_pages: BTreeSet<String>,
    /// The corner each window's picture of another size is drawn from (`draw_anchor.rs`).
    anchors: super::draw::anchor::Anchors,
    /// The page's reports laid out for another size than its picture (#269, `hosted_reports.rs`).
    held: reports::Held,
    /// The desktop that left, while the one in front slides in (`hosted_slide.rs`).
    leaving: Option<slide::Leaving>,
}

impl Hosted {
    pub fn new(scale: f64) -> Hosted {
        let mut wm = Wm::new();
        wm.set_scale(scale);
        Hosted {
            report: None,
            plan: None,
            budget: LiveBudget::new(),
            surfaces: Surfaces::new(),
            docs: Vec::new(),
            scale,
            occluded: false,
            sent: None,
            next: None,
            origin: Instant::now(),
            wm,
            preview: None,
            moving: false,
            on_their_way: BTreeSet::new(),
            spreading: false,
            held_clock: None,
            painted: PageShown::new(),
            restaged: false,
            own_pages: BTreeSet::new(),
            anchors: Default::default(),
            held: reports::Held::default(),
            leaving: None,
        }
    }

    /// `now` on the window manager's clock, in milliseconds; where a check holds it, there.
    pub fn ms(&self, now: Instant) -> f64 {
        self.held_clock.unwrap_or(self.real_ms(now))
    }

    /// `now` in milliseconds from the start, never held: the page's paints keep real time.
    fn real_ms(&self, now: Instant) -> f64 {
        now.saturating_duration_since(self.origin).as_secs_f64() * 1000.0
    }

    /// Hold the window manager's clock at `at` milliseconds (`None`: let it run), so a check sees
    /// a motion at a time of its choosing (ADR 0013). Development builds' checks only.
    pub fn hold_clock(&mut self, at: Option<f64>) {
        self.held_clock = at;
    }

    /// The spread opened or closed: while it is open every window of the desktop in front shows on
    /// its card, so a covered window's surface paints again (one that sleeps stays asleep).
    pub fn set_spreading(&mut self, on: bool) {
        self.spreading = on;
    }

    /// Plan again from the window manager's desk at `now`: where each window is drawn (held,
    /// gliding) and where the page lays it out; then look.
    pub fn replan(&mut self, now: Instant) -> Outcome {
        // The budget counts the windows the desk holds now, as their frames were last reported.
        let Some(frames) = self.report.as_ref().map(|r| r.frames.clone()) else {
            return Outcome::default();
        };
        let adopted: Vec<String> = (self.wm.desk().adopted.iter())
            .map(|a| a.id.clone())
            .collect();
        self.count(&adopted, &frames);
        let Some(report) = &self.report else {
            return Outcome::default();
        };
        let frame = self.wm.frame(self.ms(now));
        let (kept, plan) = (self.leaving.take(), self.plan.as_ref());
        self.leaving = slide::Leaving::follow(kept, &frame, plan);
        let page = self.wm.page();
        let (pan, rail) = (page.pan_of(&page.here()), page.rail_shown(page.here()));
        let (vw, vh) = (report.width, report.height);
        let mut laid: BTreeMap<String, Rect> = (page.windows().iter())
            .map(|p| (p.id.clone(), desk_wm::screen_rect(p, pan, vw, vh, rail)))
            .collect();
        if let Some(h) = &report.held {
            laid.insert(h.window.clone(), Rect::new(h.x, h.y, h.w, h.h));
        }
        // Each window's parts come from where the page's picture shows it (`hosted_picture.rs`).
        let real = self.real_ms(now);
        self.on_their_way = frame.drawn.keys().cloned().collect();
        let desk = self.wm.desk();
        let own = &self.own_pages;
        let mut places = picture::places(
            &mut self.painted,
            (desk, report),
            frame.drawn,
            laid,
            own,
            real,
        );
        // What lies above the windows: the system layer's parts and the snap preview, which the
        // windows' page parts leave to them (#159 findings 15 and 19).
        places.over = report.parts.iter().filter_map(|p| p.known()).collect();
        places.preview = frame.preview.clone();
        let plan = desk.host_plan_at(vw, vh, report.top, report, &places);
        self.plan = Some(plan);
        self.preview = frame.preview;
        self.moving = frame.moving;
        self.look(now)
    }

    /// The number of the last report taken.
    pub fn seq(&self) -> u64 {
        self.report.as_ref().map_or(0, |r| r.seq)
    }

    /// Whether the page's last report says it took and laid out the desk published as `rev`.
    pub fn page_took(&self, rev: u64) -> bool {
        self.report.as_ref().is_some_and(|r| r.applied >= rev)
    }

    /// The snap preview and the window it lies under.
    pub fn preview(&self) -> Option<&(Rect, String)> {
        self.preview.as_ref()
    }

    /// Whether something glides, so each frame plans again.
    pub fn moving(&self) -> bool {
        self.moving
    }

    /// Whether window `id` is on its way (held, gliding) rather than where it rests (#250).
    pub fn on_its_way(&self, id: &str) -> bool {
        self.on_their_way.contains(id)
    }

    /// The budget counts every app window the runtime handed over, in the order they came, its
    /// frame's state as reported (one never reported counts as live: the set keeps it while it is
    /// in sight, so its frame comes back); a stopped one is the person's to load again, so it is not
    /// counted until it is back (the runtime's policy does the same).
    fn count(&mut self, adopted: &[String], frames: &[FrameReport]) {
        let stopped: BTreeSet<&str> = (frames.iter())
            .filter(|f| f.state == FrameState::Stopped)
            .map(|f| f.app.as_str())
            .collect();
        let held: BTreeSet<&str> = (adopted.iter().map(String::as_str))
            .filter(|id| !stopped.contains(id))
            .collect();
        let counted: Vec<String> = self.budget.order().to_vec();
        for id in counted.iter().filter(|id| !held.contains(id.as_str())) {
            self.budget.untrack(id);
        }
        for id in adopted.iter().filter(|id| held.contains(id.as_str())) {
            self.budget.track(id);
            let away = (frames.iter().find(|f| &f.app == id)).is_some_and(|f| f.state.away());
            self.budget.reported(id, away);
        }
    }

    /// Decide again and step the surfaces: after a report, a new scale, the window off screen or
    /// back, or when a hidden window's time runs out.
    fn look(&mut self, now: Instant) -> Outcome {
        let (Some(plan), Some(report)) = (&self.plan, &self.report) else {
            return Outcome::default();
        };
        let ms = now.duration_since(self.origin).as_secs_f64() * 1000.0;
        // A desk nobody sees (its window closed, minimized or covered) has no window in sight: the
        // budget keeps the most recent and `unload-after` runs, as on a desktop out of sight
        // (#312, ADR 0246). The plan still says what shows once the window is back.
        let nothing = BTreeSet::new();
        let (shown, focused) = if self.occluded {
            (&nothing, None)
        } else {
            (&plan.shown, plan.focused_app.as_deref())
        };
        let decision = self.budget.decide(
            shown,
            focused,
            report.budget.live,
            report.budget.after_ms,
            ms,
        );
        self.next = decision.next;
        let live: Vec<String> = decision.keep.into_iter().collect();
        let changed = self.sent.as_ref() != Some(&live);
        if changed {
            self.sent = Some(live.clone());
        }
        // A window's app sits where the plan puts its pane; one of the page's own system layer
        // (an overlay, an edge bar) where the page lays it out.
        let spreading = self.spreading;
        let seat = |app: &str| {
            let placed = (report.frames.iter().find(|f| f.app == app)).and_then(|f| f.place);
            match placed {
                // One laid out at no size (hidden in the page) keeps the size it had; an overlay
                // not shown yet is made at the app's, which it covers once shown.
                Some(p) => Seat {
                    size: if p.width > 0.0 && p.height > 0.0 {
                        Some((p.width, p.height))
                    } else if p.layer == Layer::Overlay {
                        Some((report.width, report.height))
                    } else {
                        None
                    },
                    visible: p.shown && p.width > 0.0 && p.height > 0.0,
                },
                None => {
                    let mut seat = plan.seat(app);
                    seat.visible |= spreading && seat.size.is_some();
                    seat
                }
            }
        };
        let steps = (self.surfaces).occluded(self.occluded, &self.docs, seat, self.scale);
        Outcome {
            steps,
            live: changed.then_some(live),
            wm: Vec::new(),
        }
    }

    /// The window has a new scale (another display).
    pub fn rescale(&mut self, scale: f64, now: Instant) -> Outcome {
        self.scale = scale;
        self.wm.set_scale(scale);
        self.look(now)
    }

    /// The window went off screen or came back.
    pub fn occluded(&mut self, occluded: bool, now: Instant) -> Outcome {
        self.occluded = occluded;
        let released = occluded.then(|| self.release(now)).flatten();
        released.unwrap_or_else(|| self.look(now))
    }

    /// A hidden window's time may have run out, a window glides, or the page has been quiet long
    /// enough to have painted what it laid out.
    pub fn tick(&mut self, now: Instant) -> Outcome {
        if self.settle_picture(now) {
            return self.replan(now);
        }
        if self.moving {
            return self.replan(now);
        }
        match self.due() {
            Some(due) if now >= due => self.look(now),
            _ => Outcome::default(),
        }
    }

    /// When the budget looks again by itself, or the page's picture counts as painted.
    pub fn due(&self) -> Option<Instant> {
        let at = |ms: f64| self.origin + std::time::Duration::from_secs_f64(ms.max(0.0) / 1000.0);
        [self.next.map(at), self.picture_due().map(at)]
            .into_iter()
            .flatten()
            .min()
    }

    /// Surface `surface`'s renderer died: the runtime loads its window again (#44).
    pub fn died(&mut self, surface: &str) {
        self.surfaces.died(surface);
    }

    pub fn plan(&self) -> Option<&Plan> {
        self.plan.as_ref()
    }

    pub fn report(&self) -> Option<&DeskReport> {
        self.report.as_ref()
    }

    pub fn surfaces(&self) -> &Surfaces {
        &self.surfaces
    }

    /// The runtime's report of app `app`'s frame.
    pub fn frame(&self, app: &str) -> Option<&FrameReport> {
        self.report.as_ref()?.frames.iter().find(|f| f.app == app)
    }

    /// The windows that keep a renderer, as last decided.
    pub fn live(&self) -> &[String] {
        self.sent.as_deref().unwrap_or_default()
    }
}

/// A frame as `desk-wm` reads it: only an app surface's host names one.
fn doc(frame: &FrameReport) -> Option<FrameDoc> {
    let (_, view) = owner(&frame.host)?;
    Some(FrameDoc {
        app: frame.app.clone(),
        surface: frame.host.clone(),
        view,
        src: frame.src.clone(),
        loads: frame.loads,
        state: frame.state,
    })
}

#[path = "hosted_picture.rs"]
mod picture;

#[path = "hosted_reports.rs"]
mod reports;

#[path = "hosted_slide.rs"]
mod slide;

#[path = "hosted_protocol.rs"]
mod protocol;
pub use protocol::{message, owner};

#[cfg(test)]
#[path = "hosted_tests.rs"]
mod tests;

#[cfg(test)]
#[path = "hosted_reports_tests.rs"]
mod reports_tests;

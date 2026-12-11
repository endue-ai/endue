//! The window gestures (`surfaceInteractions` in `packages/runtime/src/surface/interactions.ts`,
//! `mountPan` in `shell/Pan.ts`): moving a window by its title bar, resizing it from one of its
//! eight grips, and Shift + drag panning the canvas. Each runs on one press (`drag.rs`) and reads
//! the desk as it is when the press becomes a drag.
//!
//! - A move takes the window with the pointer; a floating one stays inside the app. Dragged to an
//!   edge or a corner it aims at that part (`snap::Aim`, ADR 0128), and the drop snaps it there;
//!   its edges pull flush with a neighbour's or the app's within 10 px (`magnet.rs`); a
//!   filled window comes off its fill as the drag starts, its own size again with the pointer at
//!   the same share of its width, its size gliding back (ADR 0132). A pinned window does not move.
//! - A resize moves the grabbed edges, the opposite ones anchored; a floating window's stop at the
//!   app's edges. It ends a fill where it is, the window in the mode it had before it filled, so a
//!   normal window snapped and resized is on the canvas again (#159 finding 10).
//! - A pan moves the canvas of the desktop it started on, and the normal windows with it.
//!
//! Escape, the app losing the focus or the window going cancels: the window is back where it was,
//! the canvas where it started.

use serde::{Deserialize, Serialize};

use crate::coordinates::{is_floating, screen_rect, seen_rect};
use crate::desk::Desk;
use crate::fill::{own_floating, unfilled};
use crate::geometry::{MIN, clamp_rect, screen_area};
use crate::magnet::{Edges, magnet_move, magnet_resize};
use crate::math::round;
use crate::pan::PanDrag;
use crate::snap::Aim;
use crate::types::{Fill, Offset, Placement, Point, Rect, Size};
use crate::zoom::{in_sight, unzoomed, zoomed};

use super::drag::{Drag, Step};
use super::resize::{Grip, resize_rect_min};

/// What a press does, as the page found it under the pointer.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "lowercase")]
pub enum Kind {
    /// The window's title bar, away from its tools.
    Move { window: String },
    /// One of the window's grips.
    Resize { window: String, grip: Grip },
    /// A tab in its window's strip, away from the close button.
    Tab { window: String, tab: String },
    /// Shift on the empty canvas or on a title bar.
    Pan,
}

/// What a gesture shows while it runs.
#[derive(Clone, Debug, PartialEq)]
pub enum Live {
    /// The window drawn at `rect` on screen, aiming at `aim` (a move's snap).
    Window {
        id: String,
        rect: Rect,
        aim: Option<Fill>,
    },
    /// The preview of the window that would take the tab.
    Tab { window: String, rect: Option<Rect> },
    /// The canvas of `desktop` panned to `pan`.
    Pan { desktop: String, pan: Offset },
}

/// How a gesture ended.
#[derive(Clone, Debug, PartialEq)]
pub enum Done {
    /// Dropped at `rect` on screen, kept in the mode `floating` says; out of any fill.
    Place {
        id: String,
        rect: Rect,
        floating: bool,
    },
    /// Dropped at `from` with the pointer at an edge or a corner: it fills `fill`.
    Snap { id: String, fill: Fill, from: Rect },
    /// A tab dropped outside its strip.
    DetachTab {
        window: String,
        tab: String,
        at: Point,
    },
    /// The canvas of `desktop` at `pan`: where the drop left it, or where it started again.
    Pan { desktop: String, pan: Offset },
    /// Cancelled: the window is drawn where it was again.
    Back { id: String },
}

/// What a move or a resize read when the press became a drag.
#[derive(Clone, Debug, PartialEq)]
struct Window {
    start: Rect,
    /// The mode a drop keeps: the window's, or the one it had before it filled.
    floating: bool,
    aim: Option<Aim>,
    /// A filled window coming off its fill: its size glides back from the filled one, since `at`.
    unsnap: Option<(Size, f64)>,
    /// The smallest a resize leaves it: any window's, or what its app asks (`least_of`).
    least: Size,
    /// The other windows on screen, whose edges its edges pull to (`magnet.rs`).
    others: Vec<Rect>,
}

/// One gesture, from its press.
#[derive(Clone, Debug, PartialEq)]
pub struct Gesture {
    pub kind: Kind,
    drag: Drag,
    window: Option<Window>,
    pan: Option<PanDrag>,
    /// What it showed last.
    live: Option<Live>,
    /// Screen pixels to one of its units (ADR 0550): the canvas's zoom for a normal window, a
    /// pan and a tab, 1 for a window drawn as laid out (a floating or a filled one).
    zoom: f64,
}

impl Gesture {
    /// A press at `at` for `kind`.
    pub fn new(kind: Kind, at: Point) -> Gesture {
        Gesture {
            kind,
            drag: Drag::new(at),
            window: None,
            pan: None,
            live: None,
            zoom: crate::zoom::UNZOOMED,
        }
    }

    /// Screen pixels to one of its units: how the pointer's moves are read.
    pub fn zoom(&self) -> f64 {
        self.zoom
    }

    /// The window whose title, grip or tab was grabbed.
    pub fn window_id(&self) -> Option<&str> {
        Self::window_of(&self.kind)
    }

    pub(super) fn window_of(kind: &Kind) -> Option<&str> {
        match kind {
            Kind::Move { window } | Kind::Resize { window, .. } | Kind::Tab { window, .. } => {
                Some(window)
            }
            Kind::Pan => None,
        }
    }

    /// Whether the press became a drag and still runs.
    pub fn dragging(&self) -> bool {
        self.drag.dragging()
    }

    /// Whether it ended.
    pub fn over(&self) -> bool {
        self.drag.phase() == super::drag::Phase::Over
    }

    pub fn live(&self) -> Option<&Live> {
        self.live.as_ref()
    }

    fn placement(&self, desk: &Desk) -> Option<Placement> {
        desk.window(self.window_id()?)
    }

    /// The press became a drag: read the window, drawn at `drawn`, or the canvas.
    fn begin(&mut self, desk: &Desk, drawn: Rect, screen: Size, now: f64) -> bool {
        let press = self.drag.from;
        let area = screen_area(screen.w, screen.h);
        let here = desk.here();
        // A window drawn as laid out takes the pointer as it is; the rest, the canvas's zoom.
        let canvas = desk.zoom_of(&here);
        let (pan, rail) = (desk.pan_of(&here), desk.rail_shown(here));
        let held = self.placement(desk).is_some_and(|p| is_floating(&p));
        self.zoom = if held { 1.0 } else { canvas };
        // The others in its units: where each is drawn, read as the zoom reads the pointer.
        let others: Vec<Rect> = (desk.windows().iter())
            .filter(|p| Some(p.id.as_str()) != self.window_id())
            .map(|p| seen_rect(p, pan, canvas, screen.w, screen.h, rail))
            .map(|r| zoomed(r, 1.0 / self.zoom))
            .collect();
        match &self.kind {
            Kind::Tab { .. } => true,
            Kind::Pan => {
                let here = desk.here();
                self.pan = Some(PanDrag::start(desk.pan_of(&here), here));
                true
            }
            Kind::Resize { .. } => {
                // A window whose app keeps its size has no edge to drag (ADR 0226).
                let Some(p) = self.placement(desk).filter(|p| desk.resizable(p)) else {
                    return false;
                };
                self.window = Some(Window {
                    start: drawn,
                    floating: own_floating(&p),
                    aim: None,
                    unsnap: None,
                    least: desk.least_of(&p),
                    others,
                });
                true
            }
            Kind::Move { .. } => {
                let Some(p) = self.placement(desk).filter(|p| !p.pinned) else {
                    return false;
                };
                let mut window = Window {
                    start: drawn,
                    floating: is_floating(&p),
                    aim: Some(Aim::new(press, area)),
                    unsnap: None,
                    least: MIN,
                    others,
                };
                if p.restore.is_some() {
                    // Off its fill as the drag starts: its own size again, the pointer at the same
                    // share of its width, so the title bar stays under it.
                    let own = unfilled(&p);
                    let back = screen_rect(&own, pan, screen.w, screen.h, rail);
                    let share = if drawn.w > 0.0 {
                        (press.x - drawn.x) / drawn.w
                    } else {
                        0.0
                    };
                    let x = round(press.x - share * back.w);
                    window.start = Rect::new(x, drawn.y, back.w, back.h);
                    window.floating = is_floating(&own);
                    window.unsnap = Some((
                        Size {
                            w: drawn.w,
                            h: drawn.h,
                        },
                        now,
                    ));
                }
                self.window = Some(window);
                true
            }
        }
    }

    /// Where the window is with the pointer `dx`, `dy` from the press.
    fn rect(&self, dx: f64, dy: f64, screen: Size) -> Option<Rect> {
        let w = self.window.as_ref()?;
        let s = w.start;
        let area = screen_area(screen.w, screen.h);
        Some(match &self.kind {
            Kind::Resize { grip, .. } => {
                let bounds = w.floating.then_some(area);
                let r = resize_rect_min(s, *grip, dx, dy, bounds, w.least);
                let edges = Edges {
                    left: grip.west(),
                    right: grip.east(),
                    top: grip.north(),
                    bottom: grip.south(),
                };
                let pulled = magnet_resize(r, edges, &w.others, area, w.least);
                let inside = |q: Rect| {
                    q.x >= area.x
                        && q.y >= area.y
                        && q.right() <= area.right()
                        && q.bottom() <= area.bottom()
                };
                // A floating window's edges stop at the app's: no pull takes them past.
                if w.floating && inside(r) && !inside(pulled) {
                    r
                } else {
                    pulled
                }
            }
            _ => {
                let r = Rect::new(s.x + dx, s.y + dy, s.w, s.h);
                let r = magnet_move(r, &w.others, area);
                if w.floating {
                    clamp_rect(r, screen.w, screen.h)
                } else {
                    r
                }
            }
        })
    }

    fn show(&mut self, desk: &Desk, dx: f64, dy: f64, at: Point, screen: Size) -> Option<Live> {
        // The pointer and the screen in its units: what the zoom shows of the canvas.
        let (dx, dy, units) = (dx / self.zoom, dy / self.zoom, in_sight(screen, self.zoom));
        let live = match &self.kind {
            Kind::Tab { window, tab } => Live::Tab {
                window: window.clone(),
                rect: desk.tab_drop(window, tab, unzoomed(at, self.zoom), units),
            },
            Kind::Pan => {
                let pan = self.pan.as_ref()?.moved(dx, dy, &desk.here())?;
                Live::Pan {
                    desktop: desk.here(),
                    pan,
                }
            }
            Kind::Move { window } | Kind::Resize { window, .. } => {
                let rect = self.rect(dx, dy, units)?;
                let area = screen_area(screen.w, screen.h);
                let aim = (self.window.as_mut()?.aim.as_mut()).and_then(|a| a.at_in(at, area));
                Live::Window {
                    id: window.clone(),
                    rect,
                    aim,
                }
            }
        };
        self.live = Some(live.clone());
        Some(live)
    }

    /// Show the drag after a move, or return nothing for a press or a gone or pinned window.
    pub fn moved(
        &mut self,
        desk: &Desk,
        drawn: Option<Rect>,
        at: Point,
        screen: Size,
        now: f64,
    ) -> Option<Live> {
        match self.drag.moved(at) {
            Step::Nothing => None,
            Step::Started { dx, dy } => {
                let drawn = drawn.unwrap_or_default();
                if !self.begin(desk, drawn, screen, now) {
                    self.drag.cancel();
                    self.live = None;
                    return None;
                }
                self.show(desk, dx, dy, at, screen)
            }
            Step::Moved { dx, dy } => {
                if self.kind != Kind::Pan && self.placement(desk).is_none() {
                    return None;
                }
                self.show(desk, dx, dy, at, screen)
            }
        }
    }

    /// The button went up at `at`: what the drop does, when the press was a drag.
    pub fn released(&mut self, desk: &Desk, at: Point, screen: Size) -> Option<Done> {
        let (dx, dy) = self.drag.released(at)?;
        let live = self.show(desk, dx, dy, at, screen);
        self.live = None;
        match live? {
            Live::Tab { window, rect } => {
                let Kind::Tab { tab, .. } = &self.kind else {
                    return None;
                };
                rect.map(|_| Done::DetachTab {
                    window,
                    tab: tab.clone(),
                    at: unzoomed(at, self.zoom),
                })
            }
            Live::Pan { desktop, pan } => Some(Done::Pan { desktop, pan }),
            Live::Window { id, rect, aim } => {
                let floating = self.window.as_ref()?.floating;
                Some(match (aim, &self.kind) {
                    (Some(fill), Kind::Move { .. }) => Done::Snap {
                        id,
                        fill,
                        from: rect,
                    },
                    _ => Done::Place { id, rect, floating },
                })
            }
        }
    }

    /// Escape, the focus lost, the window gone: how it ends, when the press was a drag.
    pub fn cancel(&mut self) -> Option<Done> {
        if !self.drag.cancel() {
            return None;
        }
        self.live = None;
        match &self.kind {
            Kind::Pan => {
                let pan = self.pan.as_ref()?;
                let desktop = pan.desktop().to_owned();
                let back = pan.cancelled(&desktop)?;
                Some(Done::Pan { desktop, pan: back })
            }
            Kind::Tab { .. } => None,
            Kind::Move { window } | Kind::Resize { window, .. } => {
                Some(Done::Back { id: window.clone() })
            }
        }
    }

    /// A filled window coming off its fill: its size before and when it came off (`unsnap.rs`).
    pub(super) fn unsnap(&self) -> Option<(Size, f64)> {
        self.window.as_ref().and_then(|w| w.unsnap)
    }
}

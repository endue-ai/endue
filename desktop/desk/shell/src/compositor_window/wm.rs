//! The compositor offers pointer and Escape events to the window manager before routing (ADR 0153).
//! The page identifies grips and title bars, unless a system overlay covers the press. On a gliding
//! window the compositor hit-tests its drawn bounds. It publishes changes through compositor-wm
//! and held bounds through compositor-held. Native card buttons dispatch desk.frames commands
//! through compositor-run. Page window commands arrive as compositor_wm.

use std::sync::mpsc;
use std::time::{Duration, Instant};

use desk_compositor::NodeId;
use desk_compositor::glam::Vec2;
use desk_compositor::input::{Button, Input};
use desk_web::sender::Role;
use desk_wm::interact::{Kind, Op, Out};
use desk_wm::{Point, Told};
use serde_json::{Value, json};

use super::draw::CardButton;
use super::{CompositorWindow, PAGE};

/// The changes the window manager made, for the runtime to take.
pub const WM: &str = "desk://compositor-wm";
/// Where the page lays a held window out.
pub const HELD: &str = "desk://compositor-held";
/// A desk command a card's button runs.
pub const RUN: &str = "desk://compositor-run";
/// How long `desk.windows.list` waits for the page to lay out the desk it names.
const SNAPSHOT_WAIT: Duration = Duration::from_secs(1);

/// Whether a snapshot asked at `since` is answered at `now`: once the page took the desk it names,
/// at once while the window is hidden (the page lays nothing out and reports nothing then), and
/// past `SNAPSHOT_WAIT` in any case.
fn snapshot_due(since: Instant, now: Instant, caught_up: bool, hidden: bool) -> bool {
    caught_up || hidden || now.duration_since(since) >= SNAPSHOT_WAIT
}

/// A call of the page's for the window manager.
#[derive(Debug)]
pub enum Call {
    Grab {
        kind: Kind,
        x: f64,
        y: f64,
    },
    Command {
        op: Op,
        window: Option<String>,
    },
    /// What `desk.windows.list` answers, with what the runtime told of its frames and titles.
    Snapshot {
        told: Told,
        answer: mpsc::Sender<Value>,
    },
}

/// What the shell keeps for the window manager between events.
#[derive(Debug, Default)]
pub struct Gestures {
    /// The page's calls waiting for the edit they follow, by its number.
    deferred: Vec<(u64, Call)>,
    /// The runtime's edits that came ahead of one before them, by number.
    edits: Vec<(u64, Vec<Value>)>,
    /// The number of the last edit applied.
    edited: u64,
    /// `desk.windows.list` asked since, waiting for the page to lay out the desk.
    snapshots: Vec<(Instant, Told, mpsc::Sender<Value>)>,
    /// The cards' buttons as last drawn.
    pub buttons: Vec<CardButton>,
    /// The button a press holds.
    pressed: Option<NodeId>,
    /// An Escape the window manager took: its release goes nowhere either.
    escape: bool,
    /// The popups drawn, and a press on one, which the window manager never hears (#156).
    pub popups: super::input::popup_input::PopupPress,
    /// The wheel's run on the canvas (`pan.rs`).
    pub panning: super::pan::Panning,
    /// The edges of the app the pointer is at, as the page was last told (`edges.rs`).
    pub edges: super::edges::Edges,
    /// What the router was last told of the window manager's focus (`focus.rs`).
    pub focus: focus::Told,
}

impl CompositorWindow {
    /// What the window manager makes of `input` before the router routes it; whether it took the
    /// event whole (nothing else hears it).
    pub(super) fn wm_input(&mut self, input: &Input) -> bool {
        // The spread, while it is open, and the canvas map hear it first (#54).
        if let Some(taken) = self.spread_input(input) {
            return taken;
        }
        // Command + wheel and the middle button's pan, wherever the pointer is (ADR 0550).
        if self.zoom_input(input) || self.map_input(input) || self.pan_input(input) {
            return true;
        }
        let scale = self.window.scale_factor();
        let now = Instant::now();
        let ms = self.hosted.ms(now);
        let css = |at: Vec2| Point::new(f64::from(at.x) / scale, f64::from(at.y) / scale);
        let pointer = match input {
            Input::PointerMoved { x, y } => Some(css(Vec2::new(*x, *y))),
            Input::PointerButton { .. } => Some(css(self.router.pointer_state().2)),
            _ => None,
        };
        let (outs, taken) = match input {
            Input::PointerMoved { x, y } => {
                let at = css(Vec2::new(*x, *y));
                (self.hosted.wm.moved(at, ms), false)
            }
            Input::PointerButton {
                button: Button::Left,
                pressed,
            } => {
                let device = self.router.pointer_state().2;
                let at = css(device);
                let button = self.button_at(device);
                if *pressed {
                    if button.is_some() {
                        self.gestures.pressed = button;
                        return true;
                    }
                    // A grip is found by the page that lays its window out: the window's own once
                    // it is drawn from it (ADR 0201), else the desk's.
                    let grip = super::system::grip_window(&self.hosted, at);
                    if let Some(window) = &grip {
                        let own = crate::web_host::window_pages::surface_of(window);
                        let shown = self.router.targets.shown(&own);
                        self.router.press_to(if shown { &own } else { PAGE });
                    }
                    let grip = grip.is_some();
                    // Where the page hears it: a part of a window drawn ahead of the page (a glide)
                    // is the page's where the page lays it out.
                    let under = self.router.targets.surface_at(&self.scene, device);
                    let page = match under {
                        Some((surface, local)) if surface == PAGE && !grip => {
                            Point::new(f64::from(local.x), f64::from(local.y))
                        }
                        Some((surface, local)) if !grip => {
                            let own = surface.strip_prefix(crate::web_host::window_pages::SURFACE);
                            own.and_then(|id| self.hosted.plan()?.window(id))
                                .map_or(at, |w| {
                                    Point::new(
                                        w.heard.x + f64::from(local.x),
                                        w.heard.y + f64::from(local.y),
                                    )
                                })
                        }
                        _ => at,
                    };
                    // On a window still gliding, desk-wm finds what the press starts where the
                    // window is drawn (#124), its tools clear of the top chips as they are drawn,
                    // and a press on a part or a surface of the system layer above it never the
                    // window's (#139). The window under the press is in use from here (#251).
                    self.wm_sees_chrome();
                    let outs = self.hosted.wm.pressed_at(at, page);
                    self.window_pressed(at);
                    (outs, false)
                } else if let Some(held) = self.gestures.pressed.take() {
                    if button == Some(held) {
                        self.run_button(held);
                    }
                    return true;
                } else {
                    (self.hosted.wm.released(at, ms), false)
                }
            }
            // Any other button's press puts the window under it in use as well.
            Input::PointerButton { pressed: true, .. } => {
                let at = css(self.router.pointer_state().2);
                self.wm_sees_chrome();
                let outs = self.hosted.wm.press_focus(at);
                self.window_pressed(at);
                (outs, false)
            }
            Input::Key(key) if key.key == "Escape" => {
                if key.pressed {
                    let (took, outs) = self.hosted.wm.escape();
                    self.gestures.escape = took;
                    (outs, took)
                } else {
                    (Vec::new(), std::mem::take(&mut self.gestures.escape))
                }
            }
            Input::WindowFocused { focused: false } => (self.hosted.wm.cancel(), false),
            _ => return false,
        };
        self.wm_outs(outs, now);
        if let Some(at) = pointer {
            self.wm_cursor(at);
        }
        taken
    }

    /// The card's button topmost at device point `at`, if one is.
    fn button_at(&self, at: Vec2) -> Option<NodeId> {
        let hit = desk_compositor::hit_test(&self.scene, at)?;
        (self.gestures.buttons.iter())
            .any(|b| b.node == hit.node)
            .then_some(hit.node)
    }

    fn run_button(&self, node: NodeId) {
        let Some(b) = self.gestures.buttons.iter().find(|b| b.node == node) else {
            return;
        };
        let run = json!({ "command": b.command, "args": { "app": b.app } });
        self.desk.pages.emit(Role::Main, RUN, run);
    }

    /// A call of the page's that follows its edit numbered `after`: run now if that edit is
    /// applied, else once it is (each call of the page's runs on a thread of its own, so a small
    /// one may overtake the edit it follows).
    pub fn page_call(&mut self, call: Call, after: u64) {
        if self.gestures.edited < after {
            self.gestures.deferred.push((after, call));
            return;
        }
        self.run_call(call);
    }

    /// The runtime's edits numbered `seq` (#83): applied in their order, so one that overtook
    /// another waits for it; then the calls that followed them run. The first is a runtime that
    /// started (the page loaded again): its desk starts afresh.
    pub fn page_edit(&mut self, seq: u64, edits: Vec<Value>) {
        if seq == 1 && self.gestures.edited > 0 {
            self.gestures = Gestures::default();
            self.hosted.wm.reset();
        }
        self.gestures.edits.push((seq, edits));
        self.gestures.edits.sort_by_key(|(seq, _)| *seq);
        let now = Instant::now();
        while let Some(at) =
            (self.gestures.edits.iter()).position(|(seq, _)| *seq <= self.gestures.edited + 1)
        {
            let (seq, edits) = self.gestures.edits.remove(at);
            if seq <= self.gestures.edited {
                continue;
            }
            self.gestures.edited = seq;
            let outs = self.hosted.wm.edit_json(seq, &edits);
            self.wm_outs(outs, now);
            // The page's wheel panned the canvas: the wheels that follow are the window's.
            if edits.iter().any(|e| e["op"] == "pan-by") {
                self.wheel_panned(now);
            }
        }
        self.run_deferred();
    }

    /// Run the calls that waited for an edit now applied.
    pub(super) fn run_deferred(&mut self) {
        let seq = self.gestures.edited;
        let (ready, later): (Vec<_>, Vec<_>) = std::mem::take(&mut self.gestures.deferred)
            .into_iter()
            .partition(|(after, _)| *after <= seq);
        self.gestures.deferred = later;
        for (_, call) in ready {
            self.run_call(call);
        }
        self.answer_snapshots();
    }

    /// Answer the snapshots that waited for the page to lay out the desk they read: what
    /// `desk.windows.list` names is then where the page's parts are too, so a press at a window
    /// it named lands on that window's title bar. While the window is hidden the page reports
    /// nothing (it has no begin frames, `web_host/frames.rs`) and nothing can be pressed, so a
    /// snapshot is answered as the desk is at once; one that waited past `SNAPSHOT_WAIT` (a page
    /// that stopped reporting) too.
    fn answer_snapshots(&mut self) {
        let caught_up = self.hosted.page_took(self.hosted.wm.rev());
        let hidden = self.occluded;
        let now = Instant::now();
        let (ready, later): (Vec<_>, Vec<_>) = std::mem::take(&mut self.gestures.snapshots)
            .into_iter()
            .partition(|(since, ..)| snapshot_due(*since, now, caught_up, hidden));
        self.gestures.snapshots = later;
        let screen = self.hosted.wm.screen();
        for (_, told, answer) in ready {
            let snapshot = self
                .hosted
                .wm
                .desk()
                .snapshot_seen(screen.w, screen.h, &told);
            let _ = answer.send(serde_json::to_value(snapshot).unwrap_or(Value::Null));
        }
    }

    fn run_call(&mut self, call: Call) {
        let now = Instant::now();
        let outs = match call {
            // The page found that the press at `x`, `y` starts `kind`.
            Call::Grab { kind, x, y } => {
                let ms = self.hosted.ms(now);
                self.hosted.wm.grab(kind, Point::new(x, y), ms)
            }
            // The spread is the compositor's to draw: it opens or closes here (#54).
            Call::Command { op: Op::Spread, .. } => {
                self.spread_toggle();
                return;
            }
            // A window command, for window `window` or the one in use.
            Call::Command { op, window } => self.hosted.wm.run(&op, window.as_deref()),
            Call::Snapshot { told, answer } => {
                self.gestures.snapshots.push((now, told, answer));
                self.answer_snapshots();
                if !self.gestures.snapshots.is_empty() {
                    self.look_at_snapshots_after(SNAPSHOT_WAIT);
                }
                return;
            }
        };
        self.wm_outs(outs, now);
    }

    /// Look at the snapshots waiting again once `wait` has passed. The page's reports and edits
    /// look at them as they come, but a page that stopped reporting sends nothing more: without
    /// this look its snapshot waited until the call gave up (`commands.rs`, 10 s), and
    /// `desk.windows.list` failed.
    fn look_at_snapshots_after(&self, wait: Duration) {
        let pump = self.desk.pump.clone();
        std::thread::spawn(move || {
            std::thread::sleep(wait);
            pump.run(|shell, _| {
                if let Some(compositor) = shell.compositor.as_mut() {
                    compositor.answer_snapshots();
                }
            });
        });
    }

    /// Tell the runtime and the page what the window manager calls for; whether something drawn
    /// changed.
    pub(super) fn emit_wm(&self, outs: Vec<Out>) -> bool {
        let mut redraw = false;
        for out in outs {
            match out {
                Out::Publish(published) => {
                    let body = serde_json::to_value(&published).unwrap_or(Value::Null);
                    self.desk.pages.emit(Role::Main, WM, body);
                    redraw = true;
                }
                Out::Held(held) => {
                    let body = match held {
                        Some((window, r)) => json!({ "window": window,
                            "rect": { "x": r.x, "y": r.y, "w": r.w, "h": r.h } }),
                        None => json!({ "window": null }),
                    };
                    self.desk.pages.emit(Role::Main, HELD, body);
                    redraw = true;
                }
                Out::Redraw => redraw = true,
            }
        }
        redraw
    }

    /// The same, then plan and draw again.
    pub(super) fn wm_outs(&mut self, outs: Vec<Out>, now: Instant) {
        if outs.is_empty() || !self.emit_wm(outs) {
            return;
        }
        let outcome = self.hosted.replan(now);
        self.carry(outcome);
        // The router reads what the window manager has in use now, in the same turn (#251).
        self.tell_focus();
    }

    /// The window manager's state, for checks (development builds).
    pub fn wm_state(&self) -> Value {
        let wm = &self.hosted.wm;
        let preview = (self.hosted.preview())
            .map(|(r, under)| json!({ "rect": [r.x, r.y, r.w, r.h], "under": under }));
        json!({ "held": wm.held(), "holds": wm.holds(), "rev": wm.rev(), "preview": preview,
            "buttons": self.gestures.buttons.len(), "spread": self.spread_state(),
            "map": self.map_state() })
    }
}

#[path = "focus.rs"]
pub(super) mod focus;

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_snapshot_waits_for_the_page_to_take_the_desk_it_names() {
        let asked = Instant::now();
        let soon = asked + Duration::from_millis(30);
        assert!(!snapshot_due(asked, soon, false, false));
        assert!(snapshot_due(asked, soon, true, false));
        assert!(snapshot_due(asked, asked + SNAPSHOT_WAIT, false, false));
    }

    #[test]
    fn a_hidden_window_answers_a_snapshot_at_once_as_its_page_reports_nothing() {
        let asked = Instant::now();
        assert!(snapshot_due(asked, asked, false, true));
    }
}

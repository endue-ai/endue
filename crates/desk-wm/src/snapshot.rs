//! The desk as the window manager sees it: what `desk.windows.list` answers (#82), in the
//! contract's own type (`BrainDesk`, `specs/bridge/v0/brain.schema.json`), as `deskSnapshot` in
//! `packages/runtime/src/shell/desk-view.ts` answers it from the DOM's store. Every window, those
//! of the desktop in front first, front to back, then those out of the canvas in OS windows of
//! their own with their frames (#235), then those put away in the drawer, then those of the other
//! desktops in their order. Each says where it is on screen in whole CSS pixels (a window
//! on another desktop: where it is when that desktop comes to the front; one in the drawer: where
//! it comes back), its rank in its desktop's stacking order (0 at the back), how it is placed
//! (normal, floating, snapped, filled), whether it is pinned or in use, its desktop and its tabs
//! (the contract's `panes`, from when a window split inside: the one in use is the tab it shows).
//! An app window in its slot is on every desktop until it is moved (ADR 0117): it is named once,
//! where it is seen. The desktops carry their pans.
//!
//! What the window manager does not hold comes through [`Seen`]: the shell's titles for its own
//! views and how each app's frame is doing. The windows closed recently and the capabilities are
//! the command's to add; the contract's limits (64 windows, 16 panes, the strings' lengths) hold
//! here. `tests/scene.rs` and the runtime's `desk-view.scene.test.ts` build one scene and both
//! must equal the contract's vector `desk-windows-list-scene.json`.

use std::collections::BTreeMap;

use desk_bridge::{
    BrainDesk, BrainDeskDesktop, BrainDeskFill, BrainDeskOffset, BrainDeskOutFrame, BrainDeskPane,
    BrainDeskResponsiveness, BrainDeskSize, BrainDeskWindow, BrainDeskWindowState,
};
use serde::{Deserialize, Serialize};

use crate::coordinates::{is_floating, screen_rect};
use crate::desk::Desk;
use crate::math::integer;
use crate::placed::APP_VIEW;
use crate::types::{Fill, Offset, Placement};
use crate::window_key::app_of;

/// The contract's limits (`BrainDesk`).
const WINDOWS: usize = 64;
const DESKTOPS: usize = 32;
const PANES: usize = 16;
const ID: usize = 128;
const DESKTOP_ID: usize = 64;
const PANE_ID: usize = 64;
const NAME: usize = 40;
const TITLE: usize = 200;
const VIEW: usize = 256;

/// How an app's frame is doing, as the runtime knows it (ADR 0134, #39).
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Frame {
    /// Loaded and answering.
    #[default]
    Live,
    /// Put to sleep by the live budget, its state kept.
    Asleep,
    /// Loaded but not answering for 5 s: Not responding.
    Late,
    /// Stopped by the person; it waits for Reload.
    Stopped,
}

/// What a snapshot reads beyond the window manager's state.
pub trait Seen {
    /// The title of one of the shell's own views (`launcher`, `calendar`, ...), when it has one.
    fn title(&self, view: &str) -> Option<String> {
        let _ = view;
        None
    }

    /// How app `id`'s frame is doing.
    fn frame(&self, app: &str) -> Frame {
        let _ = app;
        Frame::Live
    }
}

/// Nothing beyond the state: no titles for the shell's views, every frame live.
pub struct Unseen;

impl Seen for Unseen {}

/// What the runtime tells a snapshot: the titles of the shell's own views and each app frame's
/// state, by app (one not named is live).
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct Told {
    #[serde(default)]
    pub titles: BTreeMap<String, String>,
    #[serde(default)]
    pub frames: BTreeMap<String, Frame>,
}

impl Seen for Told {
    fn title(&self, view: &str) -> Option<String> {
        self.titles.get(view).cloned()
    }

    fn frame(&self, app: &str) -> Frame {
        self.frames.get(app).copied().unwrap_or_default()
    }
}

/// Where a window is listed: on a desktop at its rank, or in the drawer.
#[derive(Clone, Copy)]
struct Seat<'a> {
    desktop: Option<&'a str>,
    z: Option<u64>,
    pan: Offset,
}

/// A whole number of pixels, as the runtime's `int` gives it: JS rounding, 0 for what is not finite.
fn int(v: f64) -> i64 {
    if v.is_finite() { integer(v) } else { 0 }
}

/// A whole size: never below 0.
fn size(v: f64) -> u64 {
    u64::try_from(int(v)).unwrap_or(0)
}

fn cut(text: &str, at: usize) -> String {
    text.chars().take(at).collect()
}

/// An app id as the app spec writes it (`AppId`): dotted lower-case words.
fn is_app_id(id: &str) -> bool {
    let parts: Vec<&str> = id.split('.').collect();
    parts.len() >= 2
        && parts.iter().all(|part| {
            let mut chars = part.chars();
            chars.next().is_some_and(|c| c.is_ascii_lowercase())
                && chars.all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '-')
        })
}

fn fill_of(fill: Fill) -> BrainDeskFill {
    match fill {
        Fill::Full => BrainDeskFill::Full,
        Fill::Left => BrainDeskFill::Left,
        Fill::Right => BrainDeskFill::Right,
        Fill::Top => BrainDeskFill::Top,
        Fill::Bottom => BrainDeskFill::Bottom,
        Fill::TopLeft => BrainDeskFill::TopLeft,
        Fill::TopRight => BrainDeskFill::TopRight,
        Fill::BottomLeft => BrainDeskFill::BottomLeft,
        Fill::BottomRight => BrainDeskFill::BottomRight,
    }
}

/// How a window is placed: a fill counts only on a floating window, the one it is drawn by.
fn state_of(p: &Placement) -> (BrainDeskWindowState, Option<BrainDeskFill>) {
    if !is_floating(p) {
        return (BrainDeskWindowState::Normal, None);
    }
    match p.fill {
        Some(Fill::Full) => (BrainDeskWindowState::Filled, Some(BrainDeskFill::Full)),
        Some(fill) => (BrainDeskWindowState::Snapped, Some(fill_of(fill))),
        None => (BrainDeskWindowState::Floating, None),
    }
}

fn yes(b: bool) -> Option<bool> {
    b.then_some(true)
}

impl Desk {
    /// A desktop's windows front to back, each with its rank from the back; the focus counts only
    /// on the desktop in front.
    fn stack(&self, desktop: &str) -> Vec<(Placement, u64)> {
        let focused = (desktop == self.here())
            .then_some(self.focused.as_deref())
            .flatten();
        let windows = self.windows_of(desktop);
        // Back to front, equal levels in desk order, as the runtime's stacking is.
        let stack = self.used.stack(&windows, focused);
        (stack.into_iter().enumerate())
            .map(|(i, (_, p))| (p.clone(), i as u64))
            .rev()
            .collect()
    }

    fn pane_snapshot(
        &self,
        p: &Placement,
        (id, view): (&str, &str),
        in_use: Option<&str>,
        seen: &dyn Seen,
    ) -> BrainDeskPane {
        let resolved = self.resolve(p, view);
        // An app's later window (ADR 0212) is adopted under its key: the pane names the app, and
        // takes the window's title and frame by the key.
        let key = (resolved.strip_prefix(APP_VIEW)).filter(|key| is_app_id(app_of(key)));
        let app = key.map(|key| app_of(key).to_owned());
        let title = match key {
            Some(key) => Some(
                (self.adopted.iter().find(|a| a.id == key))
                    .map_or_else(|| app_of(key).to_owned(), |a| a.title.clone()),
            ),
            None => seen.title(view),
        };
        let frame = key.map_or(Frame::Live, |key| seen.frame(key));
        BrainDeskPane {
            id: (!id.is_empty()).then(|| cut(id, PANE_ID)),
            view: cut(&resolved, VIEW),
            app,
            title: title.filter(|t| !t.is_empty()).map(|t| cut(&t, TITLE)),
            focused: yes(Some(id) == in_use),
            asleep: yes(frame == Frame::Asleep),
            responsiveness: match frame {
                Frame::Late => Some(BrainDeskResponsiveness::Late),
                Frame::Stopped => Some(BrainDeskResponsiveness::Stopped),
                Frame::Live | Frame::Asleep => None,
            },
        }
    }

    fn window_snapshot(
        &self,
        p: &Placement,
        seat: Seat,
        vw: f64,
        vh: f64,
        seen: &dyn Seen,
    ) -> BrainDeskWindow {
        // The rail of the desktop it sits on; a window in the drawer is drawn on the one in front.
        let rail = match seat.desktop {
            Some(desktop) => self.rail_shown(desktop),
            None => self.rail_shown(self.here()),
        };
        let rect = screen_rect(p, seat.pan, vw, vh, rail);
        // A window out of the canvas is in use whatever desktop is in front (#235).
        let focused = (seat.desktop == Some(self.here().as_str()) || p.out.is_some())
            && self.focused.as_deref() == Some(p.id.as_str());
        let tabs = p.tabs();
        let shown = p.shown().id;
        let in_use = focused.then_some(shown.as_str());
        let mut panes: Vec<BrainDeskPane> = (tabs.iter().take(PANES))
            .map(|tab| self.pane_snapshot(p, (&tab.id, &tab.view), in_use, seen))
            .collect();
        if panes.is_empty() {
            panes.push(BrainDeskPane {
                id: None,
                view: cut(&p.id, VIEW),
                app: None,
                title: None,
                focused: None,
                asleep: None,
                responsiveness: None,
            });
        }
        let (state, fill) = state_of(p);
        BrainDeskWindow {
            id: cut(&p.id, ID),
            x: int(rect.x),
            y: int(rect.y),
            w: size(rect.w),
            h: size(rect.h),
            z: seat.z,
            state: Some(state),
            fill,
            floating: yes(is_floating(p)),
            pinned: yes(p.pinned),
            focused: yes(focused),
            hidden: yes(seat.desktop.is_none()),
            desktop: seat.desktop.map(|d| cut(d, DESKTOP_ID)),
            out: None,
            panes,
        }
    }

    /// The desk now on a `vw`×`vh` app, with nothing known beyond the state ([`Unseen`]).
    pub fn snapshot(&self, vw: f64, vh: f64) -> BrainDesk {
        self.snapshot_seen(vw, vh, &Unseen)
    }

    /// The desk now on a `vw`×`vh` app: what `desk.windows.list` answers, the shell's titles and
    /// the frames' states read from `seen`.
    pub fn snapshot_seen(&self, vw: f64, vh: f64, seen: &dyn Seen) -> BrainDesk {
        fn on<'a>(desk: &Desk, desktop: &'a str, z: u64) -> Seat<'a> {
            Seat {
                desktop: Some(desktop),
                z: Some(z),
                pan: desk.pan_of(desktop),
            }
        }
        let here = self.here();
        let front = self.stack(&here);
        let mut windows: Vec<BrainDeskWindow> = (front.iter())
            .map(|(p, z)| self.window_snapshot(p, on(self, &here, *z), vw, vh, seen))
            .collect();
        // Then the windows out of the canvas (#235), where they dock back on their desktops.
        for (desktop, p) in self.out_windows() {
            let seat = Seat {
                desktop: Some(&desktop),
                z: None,
                pan: self.pan_of(&desktop),
            };
            let mut w = self.window_snapshot(&p, seat, vw, vh, seen);
            w.out = p.out.map(|f| BrainDeskOutFrame {
                x: int(f.x),
                y: int(f.y),
                w: size(f.w),
                h: size(f.h),
            });
            windows.push(w);
        }
        let away = Seat {
            desktop: None,
            z: None,
            pan: self.pan_of(&here),
        };
        windows.extend(self.drawer.iter().filter_map(|d| {
            let p = d.placement.as_ref()?;
            Some(self.window_snapshot(p, away, vw, vh, seen))
        }));
        let listed: Vec<&str> = front.iter().map(|(p, _)| p.id.as_str()).collect();
        for d in self.desktops().iter().filter(|d| d.id != here) {
            let placed = self.layout_of(d.id.as_str()).surfaces;
            for (p, z) in self.stack(&d.id) {
                if placed.iter().any(|q| q.id == p.id) || !listed.contains(&p.id.as_str()) {
                    windows.push(self.window_snapshot(&p, on(self, &d.id, z), vw, vh, seen));
                }
            }
        }
        windows.truncate(WINDOWS);
        let desktops = (self.desktops().iter().take(DESKTOPS))
            .map(|d| {
                let pan = self.pan_of(&d.id);
                let name = if d.name.is_empty() { &d.id } else { &d.name };
                BrainDeskDesktop {
                    id: cut(&d.id, DESKTOP_ID),
                    name: cut(name, NAME),
                    current: yes(d.id == here),
                    pan: Some(BrainDeskOffset {
                        x: int(pan.x),
                        y: int(pan.y),
                    }),
                }
            })
            .collect();
        BrainDesk {
            screen: BrainDeskSize {
                w: size(vw),
                h: size(vh),
            },
            windows,
            desktops: Some(desktops),
            closed: None,
            capabilities: None,
            about: None,
            afar: None,
            answers: None,
        }
    }
}

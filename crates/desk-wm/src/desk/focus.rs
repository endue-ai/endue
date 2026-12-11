//! The focus order and cycling (`desk.display.focus-next` and `focus-previous` in
//! `packages/runtime/src/policies/display.ts`, over the host's views of `shell/panes.ts` and the
//! runtime's surfaces in sight). A pane of the shell's own is a stop named `<window>/<pane>`; a
//! pane showing an app is that app's surface, a stop named by the app's id, counted once
//! (ADR 0040). Buffers name the same stops. `reveal` brings a window wholly into sight, as the
//! spread does before it gives a window the focus (ADR 0116).

use crate::coordinates::{is_floating, seen_rect};
use crate::math::{signed, step_round};
use crate::placed::APP_VIEW;
use crate::types::Offset;

use super::Desk;

/// The stop `step` places from `focused` in `order`, wrapping around: from none, `step` counts
/// from just before the first (`ids[(at + step + n) % n]` with `at` = -1, as the runtime counts).
pub fn cycle<'a>(order: &'a [String], focused: Option<&str>, step: i64) -> Option<&'a String> {
    let at = focused
        .and_then(|id| order.iter().position(|o| o == id))
        .map_or(-1, signed);
    order.get(step_round(at, step, order.len())?)
}

impl Desk {
    /// The shell's own views the windows of the desktop in front show, in reading order
    /// (`paneViews`): `<window>/<tab>` for the tab each shows, those showing an app's surface
    /// left out. A tab a window does not show is no stop: showing it is its window's (ADR 0270).
    pub fn pane_views(&self) -> Vec<String> {
        self.windows()
            .into_iter()
            .filter_map(|p| {
                let tab = p.shown();
                (!self.resolve(&p, &tab.view).starts_with(APP_VIEW))
                    .then(|| format!("{}/{}", p.id, tab.id))
            })
            .collect()
    }

    /// Every stop the focus cycles through: the views of the shell's own, then the app
    /// surfaces the desktop in front shows, in the order the runtime mounted them.
    pub fn focus_order(&self) -> Vec<String> {
        let shown: Vec<String> = self
            .windows()
            .iter()
            .flat_map(|p| self.shown_apps(p))
            .collect();
        let mut order = self.pane_views();
        order.extend(
            self.adopted
                .iter()
                .filter(|a| shown.contains(&a.id))
                .map(|a| a.id.clone()),
        );
        order
    }

    /// The stop in use: the app surface in use, else the view of the shell's own in use.
    pub fn focused_id(&self) -> Option<String> {
        if let Some(app) = self.focused_app() {
            return Some(app);
        }
        let window = self.focused_window()?;
        let p = self.window(&window)?;
        let id = format!("{window}/{}", p.shown().id);
        self.pane_views().contains(&id).then_some(id)
    }

    /// Give a stop the focus: a view of the shell's own on the desktop in front, or an app
    /// surface wherever its window is (`show_app`). Anything else changes nothing.
    pub fn focus(&mut self, id: &str) {
        if self.pane_views().iter().any(|v| v == id) {
            if let Some((window, tab)) = id.rsplit_once('/') {
                self.focus_tab(window, Some(tab));
            }
        } else if self.holds(id) {
            self.show_app(id);
        }
    }

    /// Focus the stop `step` places on (1 next, -1 previous), wrapping around; answers it.
    pub fn focus_next(&mut self, step: i64) -> Option<String> {
        let order = self.focus_order();
        let next = cycle(&order, self.focused_id().as_deref(), step)?.clone();
        self.focus(&next);
        Some(next)
    }

    /// Pan the canvas of the desktop in front just enough to bring normal window `id` wholly into
    /// sight on a `vw`×`vh` app (one larger than the app comes to its top left); floating and
    /// filled ones always are. Answers whether it panned (`reveal` in `arrange/index.ts`).
    pub fn reveal(&mut self, id: &str, vw: f64, vh: f64) -> bool {
        let Some(p) = self.window(id).filter(|p| !is_floating(p)) else {
            return false;
        };
        let here = self.here();
        let (pan, zoom) = (self.pan_of(&here), self.zoom_of(&here));
        // As the zoom draws it (ADR 0550): what it takes to bring it in on screen, on the canvas.
        let r = seen_rect(&p, pan, zoom, vw, vh, self.rail_shown(here.as_str()));
        let fit = |at: f64, length: f64, room: f64| {
            if length >= room || at < 0.0 {
                -at
            } else if at + length > room {
                room - at - length
            } else {
                0.0
            }
        };
        let (dx, dy) = (fit(r.x, r.w, vw), fit(r.y, r.h, vh));
        if dx == 0.0 && dy == 0.0 {
            return false;
        }
        self.set_pan(
            here.clone(),
            Offset::new(pan.x + dx / zoom, pan.y + dy / zoom),
        );
        // A window past the canvas's extent stays out of sight: the pan did not move.
        self.pan_of(&here) != pan
    }
}

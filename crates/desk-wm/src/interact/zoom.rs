//! The canvas's zoom and the middle button's pan on the compositor's input (ADR 0550). Command +
//! wheel zooms the canvas of the desktop in front about the pointer; a press of the middle button
//! anywhere pans it, the canvas following the pointer, as Shift + drag does from the background.
//! A gesture reads the pointer in its window's units (`Gesture::zoom`): a drop, a glide and the
//! title bar's reach are worked out there, and a window that was drawn as laid out (a fill) but
//! drops onto the zoomed canvas is brought into its units.

use crate::coordinates::is_floating;
use crate::reach::{top_within_reach, within_reach};
use crate::types::{Placement, Point, Rect, Size};
use crate::zoom::{in_sight, pan_zoomed_at, unzoomed, unzoomed_rects, zoom_stepped};

use super::gesture::{Gesture, Kind};
use super::publish::Change;
use super::wm::{Out, Wm};

impl Wm {
    /// The zoom of the desktop in front's canvas.
    pub fn zoom(&self) -> f64 {
        self.drawn.zoom_of(&self.drawn.here())
    }

    /// Command + wheel: the canvas zoomed by `factor` about the pointer at `at` (CSS pixels), the
    /// canvas point under it kept there. Publishes when the zoom changed; at its ends nothing
    /// does. Back at 100% the canvas rests on whole device pixels again.
    pub fn zoom_by(&mut self, factor: f64, at: Point) -> Vec<Out> {
        let desktop = self.drawn.here();
        let (pan, from) = (self.drawn.pan_of(&desktop), self.zoom());
        let zoom = zoom_stepped(from, factor);
        if zoom == from {
            return Vec::new();
        }
        let pan = pan_zoomed_at(pan, from, zoom, at);
        let pan = if zoom == crate::zoom::UNZOOMED {
            crate::pixels::pan_on_pixels(pan, self.scale)
        } else {
            pan
        };
        let change = Change::Zoom { desktop, zoom, pan };
        vec![self.change(change), Out::Redraw]
    }

    /// The middle button went down at `at`: it pans the canvas from there, whatever lies under
    /// it, and puts no window in use. A press of the primary button before it never takes it
    /// (no grab waits for it), and Escape puts the canvas back.
    pub fn pan_pressed(&mut self, at: Point) -> Vec<Out> {
        let out = self.cancel_gesture();
        self.press = None;
        self.waiting
            .retain(|w| !matches!(w, super::pointer::Waiting::Grab { .. }));
        self.gesture = Some(Gesture::new(Kind::Pan, at));
        out
    }

    /// The middle button went up at `at`: the pan ends where the pointer left the canvas. Whether
    /// it was a click: one that never moved, nor was put back by Escape, is not the pan's, and the
    /// shell hands it on to what lies under the pointer.
    pub fn pan_released(&mut self, at: Point, now: f64) -> (bool, Vec<Out>) {
        let clicked = (self.gesture.as_ref()).is_some_and(|g| g.kind == Kind::Pan && !g.dragging());
        (clicked, self.released(at, now))
    }

    /// Where a press at screen point `at` lies among the windows as laid out, for `p`: the zoom
    /// undone for a normal window.
    pub(super) fn laid_point(&self, p: &Placement, at: Point) -> Point {
        if is_floating(p) {
            at
        } else {
            unzoomed(at, self.zoom())
        }
    }

    /// The app and the edge bars in units of `zoom` screen pixels each.
    pub(super) fn in_units(&self, zoom: f64) -> (Size, Vec<Rect>) {
        (
            in_sight(self.screen, zoom),
            unzoomed_rects(&self.edges, zoom),
        )
    }

    /// A window moved to `rect`, in units of `zoom` screen pixels each, moved as little as it
    /// takes to keep its title bar within reach on screen.
    pub(super) fn in_reach_at(&self, rect: Rect, zoom: f64) -> Rect {
        let (screen, edges) = self.in_units(zoom);
        within_reach(rect, screen, &edges)
    }

    /// Window `id` resized by its top edge to `rect`, in units of `zoom` screen pixels each, that
    /// edge stopped where its title bar stays within reach.
    pub(super) fn top_in_reach_at(&self, id: &str, rect: Rect, zoom: f64) -> Rect {
        let least =
            (self.drawn.window(id)).map_or(crate::geometry::MIN.h, |p| self.drawn.least_of(&p).h);
        let (screen, edges) = self.in_units(zoom);
        top_within_reach(rect, screen, &edges, least)
    }

    /// A tab dropped at `at` (in units of `zoom` screen pixels each) into a window of its own.
    pub(super) fn detach_at(&mut self, window: &str, tab: &str, at: Point, zoom: f64) -> bool {
        let (screen, edges) = self.in_units(zoom);
        self.drawn
            .detach_tab(window, tab, at, screen, &edges)
            .is_some()
    }

    /// A drop at `rect`, read in units of `zoom` screen pixels each, kept in a mode whose units
    /// are the canvas's (`floating` false, at the canvas's zoom) or the screen's: a filled window
    /// coming off its fill onto the zoomed canvas lands where it was let go, its size its own.
    pub(super) fn kept_in_mode(&self, rect: Rect, zoom: f64, floating: bool) -> Rect {
        let to = if floating { 1.0 } else { self.zoom() };
        if to == zoom {
            return rect;
        }
        let k = zoom / to;
        Rect::new(rect.x * k, rect.y * k, rect.w, rect.h)
    }
}

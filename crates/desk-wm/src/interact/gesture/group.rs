//! A group's move (ADR 0565): the person picked several windows (a sweep, a plain drag on the
//! empty desk) and drags one of them, or a profile picked with them. The grabbed window moves as
//! a move does, but never aims at a part, and the others named with it go along by the same
//! distance on screen: a normal window's units are the canvas's zoom, a floating one's the
//! screen's. A pinned window, a filled one and one not on the desktop in front stay where they are,
//! and so does the whole group when the grabbed window is filled (it comes off its fill alone).

use crate::coordinates::{is_floating, screen_rect};
use crate::desk::Desk;
use crate::types::{Rect, Size};

use super::{Gesture, Kind, Live};

/// One of the others, where it started.
#[derive(Clone, Debug, PartialEq)]
pub(super) struct Along {
    id: String,
    /// Where it was on screen, in its units.
    start: Rect,
    /// Screen pixels to one of its units.
    zoom: f64,
    floating: bool,
}

/// Where another window of a group goes as the grabbed one moves.
#[derive(Clone, Debug, PartialEq)]
pub(crate) struct Moved {
    pub id: String,
    /// On screen, in its units: where its placement goes when the group drops.
    pub rect: Rect,
    pub floating: bool,
    /// Screen pixels to one of its units.
    pub zoom: f64,
}

impl Gesture {
    /// Whether `id` is one of the others named with the grabbed window.
    pub(super) fn names(&self, id: &str) -> bool {
        matches!(&self.kind, Kind::Group { with, .. } if with.iter().any(|w| w == id))
    }

    /// The press became a drag: read where each of the others is, unless the grabbed window comes
    /// off a fill (`moves` false), which it does alone.
    pub(super) fn take_along(&mut self, desk: &Desk, moves: bool, screen: Size) {
        let Kind::Group { window, with } = &self.kind else {
            return;
        };
        if !moves {
            return;
        }
        let here = desk.here();
        let (pan, rail) = (desk.pan_of(&here), desk.rail_shown(here.as_str()));
        let canvas = desk.zoom_of(&here);
        let shown = desk.windows();
        self.along = (with.iter())
            .filter(|id| *id != window)
            .filter_map(|id| shown.iter().find(|p| &p.id == id))
            .filter(|p| !p.pinned && p.fill.is_none() && p.restore.is_none())
            .map(|p| Along {
                id: p.id.clone(),
                start: screen_rect(p, pan, screen.w, screen.h, rail),
                zoom: if is_floating(p) { 1.0 } else { canvas },
                floating: is_floating(p),
            })
            .collect();
    }

    /// How far the grabbed window, at `rect` in its units, is on screen from where it started.
    fn distance(&self, rect: Rect) -> Option<(f64, f64)> {
        let start = self.window.as_ref()?.start;
        Some((
            (rect.x - start.x) * self.zoom,
            (rect.y - start.y) * self.zoom,
        ))
    }

    /// Where each of the others goes with the grabbed window at `rect`, in its units.
    pub(crate) fn along_at(&self, rect: Rect) -> Vec<Moved> {
        let Some((dx, dy)) = self.distance(rect) else {
            return Vec::new();
        };
        (self.along.iter())
            .map(|a| Moved {
                id: a.id.clone(),
                rect: Rect::new(
                    a.start.x + dx / a.zoom,
                    a.start.y + dy / a.zoom,
                    a.start.w,
                    a.start.h,
                ),
                floating: a.floating,
                zoom: a.zoom,
            })
            .collect()
    }

    /// Where window `id`, one of the others, is drawn now, in its units; none for a window the
    /// group does not move or before the press became a drag.
    pub(crate) fn along_rect(&self, id: &str) -> Option<Rect> {
        let Some(Live::Window { rect, .. }) = self.live.as_ref() else {
            return None;
        };
        if !self.along.iter().any(|a| a.id == id) {
            return None;
        }
        (self.along_at(*rect).into_iter())
            .find(|m| m.id == id)
            .map(|m| m.rect)
    }
}

//! A group in the draw list, and the layers (ADR 0425). A group that fades and is more than one item
//! is drawn off screen first, at full opacity, and then as one item at the group's: what one of its
//! items covers does not show through. It is drawn on the frame's own pixels, only moved by whole
//! ones, so its items look as they would in the frame, and the layer is read texel for texel.

use std::ops::Range;

use super::{Clip, DrawItem, ItemKind, ItemUniform, MODE_SURFACE, Read, State, Walk};
use crate::camera::Camera;
use crate::convert::px_in;
use crate::node::{GroupNode, NodeId};
use crate::types::Rect;
use glam::{Mat4, Vec2};

/// From this opacity on, what shows through is less than half of an 8-bit step: none is seen, and
/// a group that settles at almost 1 makes no layer.
const OPAQUE: f32 = 1.0 - 1.0 / 512.0;

/// A group drawn off screen.
pub(crate) struct Layer {
    /// Its items, of the list's.
    pub items: Range<usize>,
    /// The frame's whole pixels it is drawn for. The first is the target's first.
    pub bounds: Rect,
    pub target: usize,
}

/// A frame's items and its layers.
#[derive(Default)]
pub(crate) struct DrawList {
    /// The frame's own, in paint order, and after them those of the layers.
    pub items: Vec<DrawItem>,
    /// How many are the frame's own.
    pub own: usize,
    /// In the order they are drawn in: one inside another comes before it.
    pub layers: Vec<Layer>,
    /// The layers' items, until [`finish`](Self::finish).
    layered: Vec<DrawItem>,
}

impl DrawList {
    pub(super) fn clear(&mut self) {
        self.items.clear();
        self.layers.clear();
    }

    /// Put the layers' items after the frame's own.
    pub(super) fn finish(&mut self) {
        self.own = self.items.len();
        self.items.append(&mut self.layered);
        for Layer { items, .. } in &mut self.layers {
            *items = items.start + self.own..items.end + self.own;
        }
    }
}

impl Walk<'_, '_> {
    pub(super) fn group(&mut self, group: &GroupNode, children: &[NodeId], state: &State) {
        if group.opacity <= 0.0 {
            return;
        }
        let world = state.world * group.transform;
        let (clip, scissor) = match group.clip {
            Some(rect) => {
                let bounds = self.camera.screen_bounds(&world, &rect);
                let scissor = match (bounds, state.scissor) {
                    (Some(b), Some(s)) => b.intersect(&s),
                    (b, _) => b,
                };
                let Some(scissor) = scissor else { return };
                let clip = Clip {
                    from_here: Mat4::IDENTITY,
                    rect,
                };
                (Some(clip), Some(scissor))
            }
            None => {
                let clip = state.clip.map(|c| Clip {
                    from_here: c.from_here * group.transform,
                    ..c
                });
                (clip, state.scissor)
            }
        };
        let inner = State {
            world,
            clip,
            scissor,
        };
        let first = self.out.items.len();
        for child in children {
            self.visit(*child, inner);
        }
        if group.opacity < OPAQUE && self.out.items.len() > first + 1 {
            // Nothing is drawn before these in the layer, so they have nothing to blur.
            let blurs = |item: &DrawItem| matches!(item.kind, ItemKind::Backdrop { .. });
            while self.out.items.get(first).is_some_and(blurs) {
                self.out.items.remove(first);
            }
        }
        if group.opacity < OPAQUE && self.out.items.len() > first + 1 {
            self.layer(first, group.opacity);
        } else {
            self.fade(first, group.opacity);
        }
    }

    /// Draw each of the items from `first` on at `opacity`.
    fn fade(&mut self, first: usize, opacity: f32) {
        for item in &mut self.out.items[first..] {
            item.uniform.params[2] *= opacity;
        }
    }

    /// Make the items from `first` on a layer drawn at `opacity`. Where there is no target for it,
    /// each is drawn at that opacity.
    fn layer(&mut self, first: usize, opacity: f32) {
        let items = &self.out.items[first..];
        let shown = items.iter().filter_map(|item| self.bounds(item));
        let Some(mut bounds) = shown.reduce(|a, b| a.union(&b)) else {
            return self.fade(first, opacity);
        };
        if (items.iter()).any(|item| matches!(item.kind, ItemKind::Backdrop { .. })) {
            // Past its edges a blur repeats what is at them, and a layer has nothing there: one
            // empty pixel more, except where the frame ends (ADR 0426).
            let more = bounds.inflate(1.0).intersect(&self.camera.full());
            bounds = more.unwrap_or(bounds);
        }
        let size = (px_in(bounds.width), px_in(bounds.height));
        let Some(target) = (self.textures.target)(size) else {
            return self.fade(first, opacity);
        };
        let out = &mut *self.out;
        let start = out.layered.len();
        for mut item in out.items.drain(first..) {
            // These say which of the frame's pixels they begin on, and not only where they are.
            if let ItemKind::Layer { .. }
            | ItemKind::Backdrop { .. }
            | ItemKind::Surface {
                read: Read::Exact, ..
            } = item.kind
            {
                item.uniform.stroke[0] -= bounds.x;
                item.uniform.stroke[1] -= bounds.y;
            }
            out.layered.push(item);
        }
        out.layers.push(Layer {
            items: start..out.layered.len(),
            bounds,
            target,
        });
        out.items
            .push(composite(self.camera, target, bounds, opacity));
    }

    /// The frame's whole pixels `item` may be drawn on: those of its geometry, with the room its
    /// shadow and its soft edge take. A node's own bounds do not have that room at every scale and
    /// tilt (ADR 0420).
    pub(super) fn bounds(&self, item: &DrawItem) -> Option<Rect> {
        let [x0, y0, x1, y1] = item.uniform.geometry;
        let geometry = Rect::from_corners(Vec2::new(x0, y0), Vec2::new(x1, y1));
        let mvp = Mat4::from_cols_array_2d(&item.uniform.mvp);
        let bounds = self.camera.drawn_bounds(&mvp, &geometry)?;
        item.scissor.map_or(Some(bounds), |s| bounds.intersect(&s))
    }
}

/// What shows `target`, drawn for the frame's whole pixels `bounds`, at `opacity`. The clips are on
/// what was drawn into it already.
pub(crate) fn composite(camera: &Camera, target: usize, bounds: Rect, opacity: f32) -> DrawItem {
    // Both projections show the z = 0 plane one unit a pixel, and the box's own edges, a pixel out,
    // are not seen.
    let whole = bounds.inflate(1.0);
    DrawItem {
        kind: ItemKind::Layer { target },
        uniform: ItemUniform {
            stroke: [bounds.x, bounds.y, 0.0, 0.0],
            params: [0.0, 0.0, opacity, 0.0],
            mode: [MODE_SURFACE, 0, 0, 0],
            ..ItemUniform::new(camera.view_projection, bounds, whole, None)
        },
        scissor: Some(bounds),
    }
}

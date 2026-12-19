//! A window a sweep picked (ADR 0565): a ring just outside its frame, in the theme's primary, as
//! the page's `.sweep-ring` was. It lies in the window's group, so it is drawn in the same frame as
//! the window wherever the window goes: zoomed with the canvas (ADR 0550), panned, moved with its
//! group. The page drew it over the windows a few frames after the compositor had moved them, and a
//! zoom left it behind. On screen it is [`PICKED`] pixels wide at any zoom: the group draws the
//! window `zoom` times its size, so the ring is drawn `1 / zoom` times as wide in it.

use super::{Chrome, Role, WindowChrome};
use crate::convert::short_near;
use crate::node::{Node, NodeId, RectNode};
use crate::scene::{Scene, SceneError};
use crate::types::{Color, Rect, Stroke};

/// The ring's width on screen, in CSS pixels (`sweep.css`).
pub const PICKED: f32 = 2.0;

/// A zoom held in a [`Role`], in thousandths: 25% to 200% (`desk_wm::ZOOM_LEAST`, `ZOOM_MOST`).
const PER_MILLE: f32 = 1000.0;
const LEAST: u16 = 250;
const MOST: u16 = 2000;

impl Chrome {
    /// Ring `window`, drawn `zoom` times its size, as picked: just outside its frame, over its
    /// frame's shadow, letting the pointer through.
    pub fn picked(
        &mut self,
        scene: &mut Scene,
        window: &WindowChrome,
        zoom: f32,
    ) -> Result<NodeId, SceneError> {
        let zoom = if zoom.is_finite() && zoom > 0.0 {
            short_near(zoom * PER_MILLE).clamp(LEAST, MOST)
        } else {
            short_near(PER_MILLE)
        };
        let base = self.part_mut(window.frame)?.base;
        let node = self.add(scene, window.group, Role::WindowPicked { zoom }, base, "")?;
        let ring = scene
            .node(node)
            .cloned()
            .ok_or(SceneError::NoSuchNode(node))?;
        scene.set(node, ring.with_hit(false))?;
        Ok(node)
    }

    /// The ring round a window whose frame is `base`, drawn `zoom` thousandths of its size.
    pub(super) fn picked_node(&self, base: Rect, zoom: u16) -> Node {
        let w = &self.theme.window;
        let width = PICKED * PER_MILLE / f32::from(zoom.max(1));
        RectNode {
            stroke: Some(Stroke {
                width,
                color: w.picked,
            }),
            radius: w.radius + width,
            ..RectNode::new(base.inflate(width), Color::TRANSPARENT)
        }
        .into()
    }
}

#[cfg(test)]
#[path = "picked_tests.rs"]
mod tests;

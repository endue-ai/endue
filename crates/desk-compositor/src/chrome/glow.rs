//! A window Eris is at (ADR 0271, ADR 0760): lit from outside its frame, a thin rim three pixels
//! out and a small halo past it, as bright as the page says (softly while she looks at the window,
//! faintly on the one the person is using, fully while she uses it), and while she uses it one
//! light running round the rim, a lap in [`LAP_MS`]. Its colour is whose work it is (ADR 0775): her
//! gold for hers, the agents' blue for a window an agent at work uses, as their threads are. The
//! glow and the light lie under the frame in the window's group: they move with the window, show
//! only outside it and go under whatever lies over the window.

use super::{Chrome, Role, WindowChrome};
use crate::convert::{byte_near, short_near};
use crate::node::{Node, NodeId, RectNode};
use crate::scene::{Scene, SceneError};
use crate::types::{Color, Rect, Shadow, Stroke};
use glam::Vec2;
use std::f32::consts::{FRAC_PI_2, PI};

/// How far outside the frame the rim's outer edge lies, and the rim's width: a gap of
/// `RIM_OUT - RIM` between the frame and the rim.
const RIM_OUT: f32 = 3.0;
const RIM: f32 = 1.5;
/// The halo's blur radius.
const HALO: f32 = 16.0;
/// The rim's and the halo's alpha at full brightness.
const RIM_ALPHA: f32 = 0.75;
const HALO_ALPHA: f32 = 0.32;
/// The running light: its size, its own glow's blur, and that glow's alpha.
const LIGHT: f32 = 6.0;
const LIGHT_BLUR: f32 = 10.0;
const LIGHT_HALO: f32 = 0.9;
/// How many places round the rim the light can stand at.
const PLACES: u16 = 1000;

/// One lap of the running light, in milliseconds.
pub const LAP_MS: u64 = 8_000;
/// From how bright a light runs: only while she uses the window, not while she looks at it or on
/// the window the person is using.
pub const LIGHT_FROM: f32 = 0.95;

/// How far round its lap the light is, 0 to 1, `ms` after a fixed moment.
pub fn light_at(ms: u64) -> f32 {
    // A lap is 8,000 ms, so both fit a u16, which a single holds exactly.
    let exact = |n: u64| u16::try_from(n).map_or(f32::MAX, f32::from);
    exact(ms % LAP_MS) / exact(LAP_MS)
}

/// The point `t` of the way round `rect`'s outline, rounded `radius` at each corner, clockwise
/// from the left end of its top edge; `t` wraps.
pub fn rim_point(rect: Rect, radius: f32, t: f32) -> Vec2 {
    let r = radius.clamp(0.0, rect.width.min(rect.height).max(0.0) / 2.0);
    let (w, h) = (rect.width - 2.0 * r, rect.height - 2.0 * r);
    let arc = FRAC_PI_2 * r;
    let total = 2.0 * (w + h) + 4.0 * arc;
    let (left, top) = (rect.x, rect.y);
    let (right, bottom) = (left + rect.width, top + rect.height);
    if total <= 0.0 {
        return Vec2::new(left, top);
    }
    let mut d = t.rem_euclid(1.0) * total;
    let turn = |cx: f32, cy: f32, from: f32, d: f32| {
        let a = from + d / r;
        Vec2::new(cx + r * a.cos(), cy + r * a.sin())
    };
    // Each stretch in turn: an edge, then the corner after it.
    let stretches: [(f32, &dyn Fn(f32) -> Vec2); 8] = [
        (w, &|d| Vec2::new(left + r + d, top)),
        (arc, &|d| turn(right - r, top + r, -FRAC_PI_2, d)),
        (h, &|d| Vec2::new(right, top + r + d)),
        (arc, &|d| turn(right - r, bottom - r, 0.0, d)),
        (w, &|d| Vec2::new(right - r - d, bottom)),
        (arc, &|d| turn(left + r, bottom - r, FRAC_PI_2, d)),
        (h, &|d| Vec2::new(left, bottom - r - d)),
        (arc, &|d| turn(left + r, top + r, PI, d)),
    ];
    for (length, at) in stretches {
        if d < length {
            return at(d);
        }
        d -= length;
    }
    Vec2::new(left + r, top)
}

/// Whose work lights a window, which decides its colour (ADR 0775).
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum LitBy {
    /// Eris's own: her gold.
    #[default]
    Eris,
    /// An agent at work's: the agents' blue.
    Agent,
}

impl Chrome {
    /// Light `window` `level` bright, 0 (nothing is drawn) to 1, in the colour of whose work it
    /// is: under its frame, letting the pointer through.
    pub fn glow(
        &mut self,
        scene: &mut Scene,
        window: &WindowChrome,
        level: f32,
        by: LitBy,
    ) -> Result<Option<NodeId>, SceneError> {
        let level = byte_near(level.clamp(0.0, 1.0) * 100.0);
        if level == 0 {
            return Ok(None);
        }
        let base = self.part_mut(window.frame)?.base;
        let role = Role::WindowGlow { level, by };
        let node = self.add(scene, window.group, role, base, "")?;
        let lit = scene
            .node(node)
            .cloned()
            .ok_or(SceneError::NoSuchNode(node))?;
        scene.set(node, lit.with_hit(false))?;
        scene.reorder(node, 0)?;
        Ok(Some(node))
    }

    /// The light running round `window`'s rim, `at` of the way round (see [`light_at`]), while it
    /// is lit `level` bright: none below [`LIGHT_FROM`]. Under the frame, over its glow, letting
    /// the pointer through.
    pub fn glow_light(
        &mut self,
        scene: &mut Scene,
        window: &WindowChrome,
        level: f32,
        at: f32,
    ) -> Result<Option<NodeId>, SceneError> {
        if level.is_nan() || level < LIGHT_FROM {
            return Ok(None);
        }
        let level = byte_near(level.min(1.0) * 100.0);
        let at = short_near(at.rem_euclid(1.0) * f32::from(PLACES)) % PLACES;
        let base = self.part_mut(window.frame)?.base;
        let role = Role::WindowLight { level, at };
        let node = self.add(scene, window.group, role, base, "")?;
        let light = scene
            .node(node)
            .cloned()
            .ok_or(SceneError::NoSuchNode(node))?;
        scene.set(node, light.with_hit(false))?;
        let frame = scene
            .children(window.group)
            .iter()
            .position(|c| *c == window.frame);
        scene.reorder(node, frame.unwrap_or(0))?;
        Ok(Some(node))
    }

    /// The glow around a window whose frame is `base`, `level` hundredths bright.
    pub(super) fn glow_node(&self, base: Rect, level: u8, by: LitBy) -> Node {
        let w = &self.theme.window;
        let bright = f32::from(level) / 100.0;
        let colour = match by {
            LitBy::Eris => w.glow,
            LitBy::Agent => w.glow_agent,
        };
        RectNode {
            stroke: Some(Stroke {
                width: RIM,
                color: colour.fade(RIM_ALPHA * bright),
            }),
            radius: w.radius + RIM_OUT,
            shadow: Some(Shadow {
                offset: Vec2::ZERO,
                blur: HALO,
                spread: 0.0,
                color: colour.fade(HALO_ALPHA * bright),
            }),
            ..RectNode::new(base.inflate(RIM_OUT), Color::TRANSPARENT)
        }
        .into()
    }

    /// The light on the rim of a window whose frame is `base`, `at` thousandths of the way round.
    pub(super) fn light_node(&self, base: Rect, level: u8, at: u16) -> Node {
        let w = &self.theme.window;
        let bright = f32::from(level) / 100.0;
        // Along the middle of the rim.
        let middle = RIM_OUT - RIM / 2.0;
        let p = rim_point(
            base.inflate(middle),
            w.radius + middle,
            f32::from(at) / f32::from(PLACES),
        );
        let half = LIGHT / 2.0;
        RectNode {
            radius: half,
            shadow: Some(Shadow {
                offset: Vec2::ZERO,
                blur: LIGHT_BLUR,
                spread: 0.0,
                color: w.glow.fade(LIGHT_HALO * bright),
            }),
            ..RectNode::new(
                Rect::new(p.x - half, p.y - half, LIGHT, LIGHT),
                w.glow.fade(bright),
            )
        }
        .into()
    }
}

#[cfg(test)]
#[path = "glow_tests.rs"]
mod tests;

//! A surface as a draw item: which of its texture's texels it reads, and how.

use super::{ItemKind, ItemUniform, MODE_SURFACE, Read, State, Walk, antialias_margin, corners};
use crate::convert::px_in;
use crate::node::SurfaceNode;
use crate::pixels;
use crate::smaller::{self, Layout};
use crate::types::Rect;
use glam::Vec2;

impl Walk<'_, '_> {
    pub(super) fn surface(&mut self, node: &SurfaceNode, state: &State) {
        if node.opacity <= 0.0 {
            return;
        }
        let Some(size) = (self.textures.size)(node.texture) else {
            self.counts.missing_textures += 1;
            return;
        };
        // One texel a pixel: on whole pixels, read as it is (#250); else filtered where it lands.
        // Both projections show the z = 0 plane one unit a pixel, so the world is the target's.
        let whole = (node.whole_pixels)
            .then(|| pixels::whole(&state.world, node.rect, node.uv, size))
            .flatten();
        let rect = whole.map_or(node.rect, |whole| whole.rect);
        let (read, uv, fill, stroke) = if let Some(whole) = whole {
            let [x, y] = whole.origin;
            (Read::Exact, whole.uv, [0.0; 4], [x, y, 0.0, 0.0])
        } else if let Some((level, uv, inside)) = self.smaller(node, state, size) {
            let level = [level, 0.0, 0.0, 0.0];
            (Read::Smaller, uv, corners(&inside), level)
        } else {
            (Read::Filtered, node.uv, inside(node.uv, size), [0.0; 4])
        };
        let aa = antialias_margin(&state.world);
        let uniform = ItemUniform {
            uv: corners(&uv),
            fill,
            stroke,
            // A surface has no shadow: the last slot is how grey it is drawn.
            params: [
                node.radius.max(0.0),
                0.0,
                node.opacity,
                node.grey.clamp(0.0, 1.0),
            ],
            mode: [MODE_SURFACE, node.corners.square_bits(), 0, 0],
            ..self.base(state, rect.inflate(aa), rect)
        };
        let texture = node.texture;
        self.push(ItemKind::Surface { texture, read }, uniform, state);
        self.counts.nodes_drawn += 1;
    }

    /// The level of its texture's smaller copy `node` reads, drawn small enough, with its uv there
    /// and where in it it may be read (ADR 0424).
    fn smaller(
        &mut self,
        node: &SurfaceNode,
        state: &State,
        size: (u32, u32),
    ) -> Option<(f32, Rect, Rect)> {
        let texels = smaller::texels(self.camera, &state.world, node.rect, node.uv, size)?;
        let layout = Layout::of(size)?;
        let level = layout.level(texels);
        let inside = layout.inside(node.uv, level)?;
        // Between two levels, both are read.
        let levels = px_in(level.ceil()) as usize + 1;
        let there = (self.textures.copy)(node.texture, layout, levels);
        there.then(|| (level, layout.uv(node.uv), inside))
    }
}

/// Where a texture of `size` may be read for its part `uv`: half a texel in from the part's edges,
/// so nothing beside them is read.
pub(super) fn inside(uv: Rect, size: (u32, u32)) -> [f32; 4] {
    let inset = 0.5 / Vec2::new(size.0 as f32, size.1 as f32);
    let middle = (uv.min() + uv.max()) / 2.0;
    let (min, max) = (
        (uv.min() + inset).min(middle),
        (uv.max() - inset).max(middle),
    );
    [min.x, min.y, max.x, max.y]
}

//! A rectangle as draw items (ADR 0427): its shadow, which lies only around it, and its fill with
//! its stroke. Both say which corners are square, and where its gradient runs.

use super::{
    Color, ItemKind, ItemUniform, MODE_SHADOW, MODE_SHAPE, State, Walk, antialias_margin, corners,
};
use crate::node::RectNode;
use crate::types::{Corners, Fill, Rect};

impl Walk<'_, '_> {
    pub(super) fn rect(&mut self, node: &RectNode, state: &State) {
        let aa = antialias_margin(&state.world);
        let mut drawn = self.backdrop(node, state);
        let stroke = node.stroke.filter(|s| s.width > 0.0 && s.color.a > 0.0);
        let (width, edge) = stroke.map_or((0.0, Color::TRANSPARENT), |s| (s.width, s.color));
        let radius = node.radius.max(0.0);
        let [from, to] = node.fill.colours();
        if let Some(shadow) = node.shadow.filter(|s| s.color.a > 0.0) {
            let shape = node.rect.translate(shadow.offset).inflate(shadow.spread);
            let geometry = shape.inflate(shadow.blur * 1.5 + aa);
            let uniform = ItemUniform {
                fill: shadow.color.to_array(),
                stroke: [radius, from.a, to.a, edge.a],
                uv: corners(&node.rect),
                params: [
                    (node.radius + shadow.spread).max(0.0),
                    width,
                    1.0,
                    shadow.blur / 2.0,
                ],
                mode: mode(MODE_SHADOW, node.corners, node.fill, node.rect),
                ..self.base(state, geometry, shape)
            };
            self.push(ItemKind::Shape, uniform, state);
            drawn = true;
        }
        if from.a > 0.0 || to.a > 0.0 || stroke.is_some() {
            let base = self.base(state, node.rect.inflate(aa), node.rect);
            let uniform = ItemUniform {
                stroke: edge.to_array(),
                params: [radius, width, 1.0, 0.0],
                ..filled(base, node.corners, node.fill, node.rect)
            };
            self.push(ItemKind::Shape, uniform, state);
            drawn = true;
        }
        self.counts.nodes_drawn += usize::from(drawn);
    }
}

/// `base`, whose box is `rect`, filled with `fill`.
pub(super) fn filled(base: ItemUniform, round: Corners, fill: Fill, rect: Rect) -> ItemUniform {
    let [from, to] = fill.colours();
    ItemUniform {
        fill: from.to_array(),
        uv: to.to_array(),
        mode: mode(MODE_SHAPE, round, fill, rect),
        ..base
    }
}

fn mode(mode: u32, round: Corners, fill: Fill, rect: Rect) -> [u32; 4] {
    let step = fill.step(rect);
    [
        mode,
        round.square_bits(),
        step.x.to_bits(),
        step.y.to_bits(),
    ]
}

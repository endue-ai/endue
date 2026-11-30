//! What a rectangle blurs behind it as a draw item (ADR 0426), under its shadow and its fill. How it
//! is blurred is worked out once it is known whether the frame or a layer has it.

use super::{DrawItem, ItemKind, ItemUniform, MODE_SURFACE, State, Walk, antialias_margin};
use crate::blur::Blur;
use crate::node::RectNode;

impl Walk<'_, '_> {
    /// Show what is behind `node` blurred, if it asks for that and its fill does not hide it all.
    /// Whether there is such an item.
    pub(super) fn backdrop(&mut self, node: &RectNode, state: &State) -> bool {
        let stroke = node.stroke.filter(|s| s.width > 0.0);
        let filled = node.fill.colours().iter().all(|colour| colour.a >= 1.0);
        let hidden = filled && stroke.is_none_or(|s| s.color.a >= 1.0);
        if hidden || node.backdrop == 0.0 {
            return false;
        }
        let aa = antialias_margin(&state.world);
        let uniform = ItemUniform {
            params: [node.radius.max(0.0), 0.0, 1.0, 0.0],
            mode: [MODE_SURFACE, node.corners.square_bits(), 0, 0],
            ..self.base(state, node.rect.inflate(aa), node.rect)
        };
        let item = DrawItem {
            kind: ItemKind::Shape,
            uniform,
            scissor: state.scissor,
        };
        let shown = self.bounds(&item);
        let Some(blur) = shown.and_then(|shown| Blur::new(node.backdrop, &state.world, shown))
        else {
            return false;
        };
        let (_, texels) = blur.result();
        let uniform = ItemUniform {
            stroke: [blur.area.x, blur.area.y, texels, 0.0],
            ..uniform
        };
        self.push(ItemKind::Backdrop { blur }, uniform, state);
        true
    }
}

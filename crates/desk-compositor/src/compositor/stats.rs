//! What drawing a frame took.

use std::time::Duration;

use crate::types::Rect;

/// What one [`Compositor::render`](super::Compositor::render) call did.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct FrameStats {
    /// Whether a frame was drawn; `false` when nothing was damaged and nothing animates, and the
    /// target was left untouched (do not present it).
    pub drawn: bool,
    /// The screen region that changed since the last drawn frame (the whole frame is redrawn).
    pub damage: Option<Rect>,
    /// CPU time spent walking the scene, encoding and submitting (the GPU runs after).
    pub compose_time: Duration,
    /// Leaf nodes that produced pixels (rects, surfaces, text; the wallpaper is not counted).
    pub nodes_drawn: usize,
    /// Of all its passes.
    pub draw_calls: usize,
    /// Render passes: the frame's own, one for each layer, one for each level of a smaller copy
    /// that was drawn (ADR 0424), and for each backdrop its blur's and one more (ADR 0426).
    pub passes: usize,
    /// Groups drawn off screen first, as they fade (ADR 0425).
    pub layers: usize,
    /// Rectangles that show what is behind them blurred (ADR 0426).
    pub backdrops: usize,
    pub textures_resident: usize,
    /// Surfaces skipped because their texture is not registered.
    pub missing_textures: usize,
    /// Glyphs the frame's text nodes drew, and how many of them no font had.
    pub glyphs: usize,
    pub missing_glyphs: usize,
    /// Some node animates: schedule the next frame.
    pub animating: bool,
}

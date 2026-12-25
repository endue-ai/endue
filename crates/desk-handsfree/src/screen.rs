//! What the session asks the screen to draw. The person sees one line and a mark, numbers over
//! what can be pressed, a grid, or a short list to pick from; never the steps behind them.

use desk_computer::Rect;
use desk_spoken::Shown;

/// A number and where to draw it.
#[derive(Debug, Clone, PartialEq)]
pub struct Tag {
    pub number: u32,
    pub frame: Rect,
}

/// Draws for the session. The shell implements it; tests record it.
pub trait Screen: Send + Sync {
    /// The one line and its mark.
    fn show(&self, shown: &Shown);
    /// Numbers over what can be pressed; empty takes them away.
    fn numbers(&self, tags: &[Tag]);
    /// A short numbered list to pick from: app names, or what can be said.
    fn list(&self, items: &[String]);
}

/// A screen that draws nothing.
#[derive(Debug, Default, Clone, Copy)]
pub struct NoScreen;

impl Screen for NoScreen {
    fn show(&self, _: &Shown) {}
    fn numbers(&self, _: &[Tag]) {}
    fn list(&self, _: &[String]) {}
}

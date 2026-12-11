//! What a scene was drawn with (`draw.rs`): what the input router, the web host, the spread, the
//! map and accessibility take from it once it is laid out.

use desk_compositor::a11y::ChromeSpread;
use desk_compositor::{NodeId, Rect};

use super::super::draw_map::MapDrawn;
use super::{CardButton, Shown};

/// What a scene was drawn with: the nodes that show surfaces, the cards' buttons, the parts of the
/// desk's system surface drawn whole above the windows, and the system layer back to front (the
/// page's own app surfaces by app, the desk's page as `desk`); and the spread's and the canvas
/// map's nodes.
#[derive(Debug, Default)]
pub struct Drawn {
    pub shown: Shown,
    pub buttons: Vec<CardButton>,
    pub parts: Vec<String>,
    pub order: Vec<String>,
    /// Each spread card's node a hit test finds, and its window.
    pub cards: Vec<(NodeId, String)>,
    /// The spread's bar.
    pub bar: Vec<NodeId>,
    /// The spread for assistive technology.
    pub spread: Option<ChromeSpread>,
    pub map: Option<MapDrawn>,
    /// Each app surface drawn live, by host, and where (the web host's screens and the popups
    /// over them, `draw_popup::flush`); how many of them had their popups drawn; and where those
    /// are, by host.
    pub placed: Vec<(String, Rect)>,
    pub flushed: usize,
    pub popups: Vec<(String, desk_wm::Rect)>,
    /// Each app surface drawn in a window drawn from its own page, and that page (ADR 0201).
    pub pages: Vec<(String, String)>,
    /// Where the system layer covers every window: its parts, its surfaces, scrims and the map.
    pub over: Vec<Rect>,
    /// Each window, by id, and where its frame is drawn: its picture's size while it is resized.
    pub windows: Vec<(String, Rect)>,
    /// Each surface drawn in a window the canvas's zoom scales, by host, and that zoom: its popup
    /// is drawn at it too (ADR 0550).
    pub zoomed: Vec<(String, f32)>,
}

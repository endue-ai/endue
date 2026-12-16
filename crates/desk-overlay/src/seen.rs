//! The windows on the screen, as the OS lists them front to back, for her threads outside the desk
//! (ADR 0790): which show something a thread keeps off, and where the window a thread reaches is
//! among them. The shell reads the list; this says what it means.

use crate::marks::{Display, Frame};

/// One window on the screen, as the OS lists it, front to back.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Seen {
    /// The OS's number for it.
    pub id: u32,
    pub frame: Frame,
    /// 0 for normal windows; panels, the Dock and the menu bar sit higher, the desktop lower.
    pub layer: i32,
    /// The desk's own: its window, a window popped out of it, its HUD, its overlays.
    pub ours: bool,
    /// The app's name, and its bundle id where the OS gives one.
    pub app: String,
    pub bundle: Option<String>,
}

/// What a thread outside the desk reaches.
#[derive(Clone, Debug, PartialEq)]
pub enum Target {
    /// One of the desk's own windows, by where the desk put it: a window popped out of the desk.
    Ours(Frame),
    /// Another app's window: the one the OS numbers so, else its app's front window, the app named
    /// by bundle id or name.
    App {
        app: Option<String>,
        window: Option<u32>,
    },
}

/// How far a window the OS lists may lie from where the desk put it, on each edge.
const NEAR: f64 = 2.0;
/// An app's window smaller than this is not one a thread goes to: a palette, a tooltip.
const SMALLEST: (f64, f64) = (80.0, 60.0);

fn near(a: &Frame, b: &Frame) -> bool {
    (a.x - b.x).abs() <= NEAR
        && (a.y - b.y).abs() <= NEAR
        && (a.right() - b.right()).abs() <= NEAR
        && (a.bottom() - b.bottom()).abs() <= NEAR
}

/// The windows that show something, front to back, as places in `seen`: every window at a layer
/// from 0 up but the desk's own see-through ones over a whole display, and none with no size.
pub fn covers(seen: &[Seen], displays: &[Display]) -> Vec<usize> {
    (seen.iter().enumerate())
        .filter(|(_, w)| w.layer >= 0 && w.frame.width > 0.0 && w.frame.height > 0.0)
        .filter(|(_, w)| {
            !(w.ours && w.layer > 0 && displays.iter().any(|d| near(&d.frame, &w.frame)))
        })
        .map(|(at, _)| at)
        .collect()
}

/// Where `target` is: its frame, and how many of `covers` (places in `seen`) lie in front of it.
/// `None` while it is not on the screen.
pub fn find(target: &Target, seen: &[Seen], covers: &[usize]) -> Option<(Frame, usize)> {
    let mine = |w: &Seen| match target {
        Target::Ours(frame) => w.ours && w.layer == 0 && near(&w.frame, frame),
        Target::App {
            window: Some(id), ..
        } => w.id == *id && w.layer == 0,
        Target::App {
            app: Some(app),
            window: None,
        } => {
            let named = |name: &str| name.eq_ignore_ascii_case(app.trim());
            !w.ours
                && w.layer == 0
                && w.frame.width >= SMALLEST.0
                && w.frame.height >= SMALLEST.1
                && (named(&w.app) || w.bundle.as_deref().is_some_and(named))
        }
        Target::App { .. } => false,
    };
    (covers.iter().enumerate()).find_map(|(depth, &at)| {
        let w = seen.get(at)?;
        mine(w).then_some((w.frame, depth))
    })
}

//! The window a mouse act goes into (ADR 1015): its events are handed to the app whose window it is,
//! and say themselves where in it they are and which keys are held. The system's pointer stays where
//! the person has it, and nothing waits for their hands to leave it.

use crate::Point;
use crate::keys::Modifiers;
use crate::screen::Window;

/// What only the system's own pointer presses, by the id of its app, lower case: the Dock, which is
/// no window of an app's, and the picture of the person's iPhone, which passes on what a hand does.
const BY_HAND: [&str; 2] = ["com.apple.dock", "com.apple.screencontinuity"];
/// The menu bar's window belongs to the window server, which takes no events itself.
const SERVER: &str = "Window Server";

/// Where a mouse act's events go, while it runs.
#[derive(Debug, Clone, PartialEq)]
pub struct Inside {
    pub window: Window,
    /// Where the hand is, in points of the screen. A turn of the wheel names no place: it is here.
    pub at: Point,
    /// The keys held through the act. No key is pressed for it.
    pub held: Modifiers,
}

impl Inside {
    /// Where the hand is from the top left of the window.
    pub fn local(&self) -> Point {
        let bounds = self.window.bounds;
        Point::new(self.at.x - bounds.x, self.at.y - bounds.y)
    }
}

/// Whether nothing but the system's pointer presses what `window` shows.
pub(crate) fn by_hand(window: &Window) -> bool {
    let id = window.bundle_id.as_deref().unwrap_or_default();
    let named = BY_HAND.iter().any(|one| id.eq_ignore_ascii_case(one));
    named || (id.is_empty() && window.app == SERVER)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::Rect;

    fn window(app: &str, bundle_id: Option<&str>) -> Window {
        Window {
            id: 1,
            pid: 7,
            app: app.to_owned(),
            bundle_id: bundle_id.map(str::to_owned),
            title: None,
            bounds: Rect::new(-1200.0, 40.0, 800.0, 600.0),
            layer: 0,
            on_screen: true,
            alpha: 1.0,
        }
    }

    #[test]
    fn a_place_is_counted_from_the_windows_own_corner() {
        let inside = |x, y| Inside {
            window: window("Notes", Some("com.apple.Notes")),
            at: Point::new(x, y),
            held: Modifiers::default(),
        };
        // On a display left of the main one, whose points are below zero.
        assert_eq!(inside(-1200.0, 40.0).local(), Point::new(0.0, 0.0));
        assert_eq!(inside(-1000.5, 100.0).local(), Point::new(199.5, 60.0));
    }

    #[test]
    fn the_dock_the_menu_bar_and_a_phone_take_only_a_hand() {
        for (app, id, only) in [
            ("Dock", Some("com.apple.dock"), true),
            ("iPhone Mirroring", Some("com.apple.ScreenContinuity"), true),
            ("Window Server", None, true),
            ("Google Chrome", Some("com.google.Chrome"), false),
            ("메모", Some("com.apple.Notes"), false),
            ("an app of no name", None, false),
            ("Window Server", Some("a.window.server"), false),
        ] {
            assert_eq!(by_hand(&window(app, id)), only, "{app}");
        }
    }
}

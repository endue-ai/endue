//! An app that has the keys and shows the person nothing (ADR 1010). macOS calls it the frontmost one all the
//! same: Universal Control is, with no window, for as long as the pointer is on another device beside this
//! computer. What the person has in front is then the app whose menu bar is still there, which the macOS
//! driver takes in its place.

use crate::Error;
use crate::apps::App;
use crate::screen::Window;

/// Nothing behind the lock screen is in front, whatever the window list tells of the screen itself.
const LOCK_SCREEN: &str = "com.apple.loginwindow";

/// Whether `app` shows nothing: it is no ordinary app, and none of the windows on the screen is one of its
/// own to do anything in. `on_screen` lists them and is asked for no ordinary app; where it fails, the app
/// may show something.
pub(crate) fn unseen(app: &App, on_screen: impl FnOnce() -> Result<Vec<Window>, Error>) -> bool {
    if app.regular || app.bundle_id.as_deref() == Some(LOCK_SCREEN) {
        return false;
    }
    // The icon that an app has in the menu bar is no window to do anything in.
    let its = |window: &Window| window.pid == app.pid && window.works();
    on_screen().is_ok_and(|windows| !windows.iter().any(its))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{ErrorCode, Rect};

    const PID: i32 = 801;

    fn app(regular: bool, bundle: &str) -> App {
        App {
            pid: PID,
            name: "UniversalControl".to_owned(),
            bundle_id: Some(bundle.to_owned()),
            path: None,
            active: true,
            hidden: false,
            regular,
        }
    }

    fn agent() -> App {
        app(false, "com.apple.universalcontrol")
    }

    /// A window of `pid` this large, on the screen.
    fn window(pid: i32, width: f64, height: f64) -> Window {
        Window {
            id: 1,
            pid,
            app: String::new(),
            bundle_id: None,
            title: None,
            bounds: Rect::new(0.0, 0.0, width, height),
            layer: 0,
            on_screen: true,
            alpha: 1.0,
        }
    }

    fn among(windows: Vec<Window>) -> bool {
        unseen(&agent(), || Ok(windows))
    }

    #[test]
    fn an_agent_with_no_window_shows_nothing() {
        assert!(among(Vec::new()));
        assert!(among(vec![window(502, 1200.0, 800.0)]), "another app's");
        // As Universal Control was found: a window of no size, listed and not on the screen.
        let none = Window {
            on_screen: false,
            ..window(PID, 0.0, 0.0)
        };
        assert!(among(vec![none, window(502, 1200.0, 800.0)]));
    }

    #[test]
    fn a_window_nobody_does_anything_in_is_none() {
        assert!(among(vec![window(PID, 30.0, 24.0)]), "a menu bar's icon");
        assert!(among(vec![window(PID, 79.0, 600.0)]), "too narrow");
        assert!(among(vec![window(PID, 600.0, 59.0)]), "too low");
        let clear = Window {
            alpha: 0.0,
            ..window(PID, 1200.0, 800.0)
        };
        let away = Window {
            on_screen: false,
            ..window(PID, 1200.0, 800.0)
        };
        assert!(among(vec![clear, away]));
    }

    #[test]
    fn an_agent_that_shows_a_window_is_in_front() {
        assert!(!among(vec![window(PID, 80.0, 60.0)]));
        // A panel of a menu bar's app is above the ordinary windows.
        let panel = Window {
            layer: 101,
            ..window(PID, 320.0, 480.0)
        };
        assert!(!among(vec![window(502, 1200.0, 800.0), panel]));
    }

    #[test]
    fn an_ordinary_app_is_in_front_without_a_window_and_costs_no_look() {
        let finder = app(true, "com.apple.finder");
        assert!(!unseen(&finder, || panic!("the windows were asked for")));
    }

    #[test]
    fn nothing_behind_the_lock_screen_comes_in_front() {
        let lock = app(false, "com.apple.loginwindow");
        assert!(!unseen(&lock, || Ok(Vec::new())));
    }

    #[test]
    fn where_the_windows_cannot_be_told_it_may_show_one() {
        let fails = || Err(Error::new(ErrorCode::IoError, "no list"));
        assert!(!unseen(&agent(), fails));
    }
}

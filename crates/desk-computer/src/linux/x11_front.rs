//! Which app is in front on X11, and an app brought there. The window manager is asked for it and
//! may leave it where it is, so what came of the ask is looked at (ADR 0899).

use std::time::Duration;

use x11rb::protocol::xproto::{AtomEnum, Window as XWindow};

use super::x11::X11;
use crate::apps::App;
use crate::pace::{SystemClock, within};
use crate::{Error, ErrorCode};

/// How long a window manager may take to bring an app forward, and how often it is looked for.
const COMING: Duration = Duration::from_secs(1);
const STEP: Duration = Duration::from_millis(10);

impl X11 {
    /// The pid of the active window's app (`_NET_ACTIVE_WINDOW`).
    pub(crate) fn active_pid(&self) -> Option<i32> {
        let window = *self
            .cardinals(self.root, self.atoms.active, AtomEnum::WINDOW)
            .first()?;
        self.pid(window)
    }

    /// Bring `app` to the front by its `window`, asking as a pager does.
    pub(super) fn bring(&self, app: &mut App, window: XWindow) -> Result<(), Error> {
        self.message(window, self.atoms.active, [2, 0, 0, 0, 0])?;
        let mut there = || self.active_pid() == Some(app.pid);
        app.active = within(&SystemClock::new(), COMING, STEP, &mut there);
        if app.active {
            return Ok(());
        }
        Err(Error::new(
            ErrorCode::IoError,
            format!(
                "the window manager did not bring the app of pid {} to the front",
                app.pid
            ),
        ))
    }
}

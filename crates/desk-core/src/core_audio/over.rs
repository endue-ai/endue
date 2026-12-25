//! Where the window of a heard app lies over the desk's own (ADR 0951): what the desk prepares
//! during a call opens beside the call, not under it. Read once, as the capture begins.

use desk_bridge::ComputerRect;
use desk_computer::screen::Window;

use crate::handler::Core;

impl Core {
    /// Where the largest window of app `pid` lies over the desk's, from the desk's top left.
    pub(super) fn over_the_desk(&self, pid: i32) -> Option<ComputerRect> {
        let windows = self.windows_on_screen();
        let me = i32::try_from(std::process::id()).ok()?;
        over(largest(&windows, pid)?, largest(&windows, me)?)
    }
}

/// The largest ordinary window of app `pid` that can be seen.
fn largest(windows: &[Window], pid: i32) -> Option<&Window> {
    let area = |w: &Window| w.bounds.width * w.bounds.height;
    windows
        .iter()
        .filter(|w| w.pid == pid && w.layer == 0 && w.on_screen && w.alpha > 0.0)
        .max_by(|a, b| area(a).total_cmp(&area(b)))
}

/// `app`'s frame from the top left of `desk`'s; none where they do not touch.
fn over(app: &Window, desk: &Window) -> Option<ComputerRect> {
    let (a, d) = (app.bounds, desk.bounds);
    let across = a.x < d.x + d.width && d.x < a.x + a.width;
    let down = a.y < d.y + d.height && d.y < a.y + a.height;
    (across && down).then_some(ComputerRect {
        x: a.x - d.x,
        y: a.y - d.y,
        width: a.width,
        height: a.height,
    })
}

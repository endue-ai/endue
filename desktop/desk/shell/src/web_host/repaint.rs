//! Pages paint whole again (#896, ADR 0415): the window's GPU device was lost, and the one made
//! after it holds no picture of them. Each page in sight is asked for its whole frame, and the desk
//! frames to paint it with. One out of sight is asked when it shows, as ever (`Action::Hide`).

use cef::*;

use super::lifecycle::State;
use super::view::SharedView;
use super::{WebHost, frames};

impl WebHost {
    /// Every page in sight paints whole again (on the UI thread).
    pub fn repaint(&self) {
        let shown: Vec<(Browser, SharedView)> = {
            let inner = self.inner();
            (inner.records.values())
                .filter(|r| r.state == State::Live { hidden: false })
                .filter_map(|r| Some((r.browser.clone()?, r.view.clone())))
                .collect()
        };
        for (browser, view) in shown {
            whole(&browser, &view);
        }
    }
}

/// Tell `browser`, whose view is `view`, that it is hidden, or shown again. Shown, it lays out and
/// paints again (past ten browsers that were hidden together only some paint again until they lay
/// out once more, the probe's `many`), and a surface that exports its accessibility starts that
/// over (`a11y::shown`).
pub fn hidden(browser: &Browser, view: &SharedView, hidden: bool) {
    let Some(host) = browser.host() else { return };
    host.was_hidden(i32::from(hidden));
    if !hidden {
        host.was_resized();
        host.invalidate(PaintElementType::VIEW);
        super::view::a11y::shown(browser, view);
    }
}

/// `browser`, whose view is `view`, paints whole again, and the popup widget it has open.
pub fn whole(browser: &Browser, view: &SharedView) {
    let Some(host) = browser.host() else { return };
    let popup = view.lock().popup.place().is_some();
    host.invalidate(PaintElementType::VIEW);
    if popup {
        host.invalidate(PaintElementType::POPUP);
    }
    frames::woken(browser.identifier());
}

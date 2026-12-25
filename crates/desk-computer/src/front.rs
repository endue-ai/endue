//! What one app shows the person in front (ADR 0615): the title of its window, the text selected in
//! it, the page a browser window shows and the document an editor window holds. Eris reads it with
//! the person's line, so "this" means what they look at in any app. `Computer::front` answers it;
//! its default reads the window list only, which gives the title.

use crate::screen::Window;

/// What an app shows in front, as far as the platform can read it. Every text is as the app gives
/// it, uncut: the reader decides how much of it to keep.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Front {
    /// The title of its focused window, or of its frontmost window from the window list.
    pub title: Option<String>,
    /// The text selected in its focused element. Never read from a secure field.
    pub selection: Option<String>,
    /// The page its focused window shows (`AXURL` of the window's web area on macOS).
    pub url: Option<String>,
    /// The document its focused window holds (`AXDocument` on macOS): a file URL or a path.
    pub document: Option<String>,
    /// The focused element is a secure text field (a password box).
    pub secure: bool,
}

impl Front {
    /// The title of `pid`'s frontmost normal window in `windows` (front to back), and nothing else:
    /// what a platform without a deeper reading gives.
    pub fn from_windows(windows: &[Window], pid: i32) -> Self {
        let title = windows
            .iter()
            .find(|w| w.pid == pid && w.layer == 0 && w.on_screen && w.alpha > 0.0)
            .and_then(|w| w.title.clone())
            .filter(|t| !t.trim().is_empty());
        Self {
            title,
            ..Self::default()
        }
    }

    /// Whether it says nothing at all.
    pub fn is_empty(&self) -> bool {
        self.title.is_none()
            && self.selection.is_none()
            && self.url.is_none()
            && self.document.is_none()
    }
}

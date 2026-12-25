//! The desk's icon beside the system's settings (ADR 0827). When `system.accessOpen` opens a privacy
//! page, the core hands it here (`desk_core::SettingsGuide`), and a small panel docks under the
//! system's window: on the Accessibility and Screen Recording pages, the desk's icon to drag into
//! the list, as the system takes an app it never listed; on the other pages, which list an app once
//! it asked, the words to turn the desk on there. The person does it, never the desk: the panel only
//! shows what to do and where.
//!
//! A watcher thread follows the page: where the system's window is (the window list, no permission
//! needed), whether it is in front, and whether the permission is on yet (`system.access`, read
//! as the runtime reads it). The panel follows the window, hides while another app is in front,
//! says the permission is on once it is and leaves, and also leaves when the window closes, after
//! three minutes, or when the person closes it. Each new page replaces the one before. The panel
//! itself is AppKit's (`settings_guide/macos.rs`); elsewhere nothing shows.

#[cfg(target_os = "macos")]
mod follow;
#[cfg(target_os = "macos")]
mod macos;
#[cfg(test)]
mod tests;
#[cfg(target_os = "macos")]
mod views;

use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};

use desk_bridge::SystemNeed;
use desk_computer::Rect;
use desk_computer::screen::{Display, Window};

/// The system's settings, whose window the panel docks under.
pub const SYSTEM_SETTINGS: &str = "com.apple.systempreferences";
/// The desk as the system lists it (ADR 0815).
pub const APP_NAME: &str = "endue";
/// How often the watcher looks at the page.
pub const TICK: Duration = Duration::from_millis(250);
/// How often the permission is read: `system.access` asks every source, Automation by an Apple
/// event to each app.
pub const READ_EVERY: Duration = Duration::from_secs(1);
/// How long a page is followed at most, as long as her walk waits on one (ADR 0813).
pub const LONGEST: Duration = Duration::from_secs(180);
/// How long the system's window may be out of sight before the panel leaves.
pub const GONE: Duration = Duration::from_secs(5);
/// How long the panel says the permission is on before it leaves.
pub const ON_FOR: Duration = Duration::from_millis(1600);
/// The panel's size, in points.
pub const HEIGHT: f64 = 136.0;
const MIN_WIDTH: f64 = 340.0;
const MAX_WIDTH: f64 = 520.0;
/// Between the panel and the window's edges.
const INSET: f64 = 16.0;
const GAP: f64 = 8.0;

/// What the panel offers on a need's page.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Kind {
    /// The page takes an app dragged into its list: the desk's icon to drag.
    Drag,
    /// The page lists the desk once it asked: the words to turn it on there.
    TurnOn,
}

/// What the panel offers on `need`'s page; `None` for a page laid out otherwise (Automation lists
/// each app's targets, Notifications opens on a list of apps), which gets no panel.
pub fn kind_of(need: SystemNeed) -> Option<Kind> {
    match need {
        SystemNeed::Accessibility | SystemNeed::ScreenRecording => Some(Kind::Drag),
        SystemNeed::Microphone
        | SystemNeed::Speech
        | SystemNeed::Camera
        | SystemNeed::Calendar
        | SystemNeed::Reminders
        | SystemNeed::Contacts => Some(Kind::TurnOn),
        SystemNeed::Automation | SystemNeed::Notifications => None,
    }
}

/// The id of `need`'s name in the shell's words.
pub fn name_id(need: SystemNeed) -> &'static str {
    match need {
        SystemNeed::Microphone => "desk.guide.need.microphone",
        SystemNeed::Speech => "desk.guide.need.speech",
        SystemNeed::Accessibility => "desk.guide.need.accessibility",
        SystemNeed::ScreenRecording => "desk.guide.need.screenRecording",
        SystemNeed::Camera => "desk.guide.need.camera",
        SystemNeed::Calendar => "desk.guide.need.calendar",
        SystemNeed::Reminders => "desk.guide.need.reminders",
        SystemNeed::Contacts => "desk.guide.need.contacts",
        SystemNeed::Automation => "desk.guide.need.automation",
        SystemNeed::Notifications => "desk.guide.need.notifications",
    }
}

/// What the panel says, in the desk's language.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Look {
    pub kind: Kind,
    /// The line beside the arrow.
    pub title: String,
    /// What it gives, under it.
    pub body: String,
    /// Once the permission is on: the line that says so.
    pub on: String,
    /// The close button's help.
    pub close: String,
}

/// The words of `need`'s panel in `language`.
pub fn look(language: crate::words::Language, need: SystemNeed, kind: Kind) -> Look {
    let name = crate::words::text(language, name_id(need));
    let params = [("app", APP_NAME), ("need", name.as_str())];
    let (title, body) = match kind {
        Kind::Drag => ("desk.guide.drag", "desk.guide.dragBody"),
        Kind::TurnOn => ("desk.guide.turnOn", "desk.guide.turnOnBody"),
    };
    Look {
        kind,
        title: crate::words::filled(language, title, &params),
        body: crate::words::filled(language, body, &params),
        on: crate::words::filled(language, "desk.guide.on", &params),
        close: crate::words::text(language, "desk.guide.close"),
    }
}

/// The app bundle the running program `exe` belongs to (`<name>.app/Contents/MacOS/<exe>`): what the
/// person drags into the list. `None` for a program run outside one, which the list cannot take.
pub fn bundle_of(exe: &Path) -> Option<PathBuf> {
    let macos = exe.parent()?;
    let contents = macos.parent()?;
    let bundle = contents.parent()?;
    let named = |path: &Path, name: &str| path.file_name().is_some_and(|n| n == name);
    let app = bundle.extension().is_some_and(|ext| ext == "app");
    (named(macos, "MacOS") && named(contents, "Contents") && app).then(|| bundle.to_path_buf())
}

/// The system's settings window among `windows` (front to back), and whether it is the one in
/// front: the first window at the normal level that is not the desk's own (`own`, its process).
pub fn settings_window(windows: &[Window], own: i32) -> (Option<Rect>, bool) {
    let normal = |w: &&Window| {
        w.layer == 0 && w.on_screen && w.alpha > 0.0 && w.bounds.width > 100.0 && w.pid != own
    };
    let is_settings = |w: &&Window| w.bundle_id.as_deref() == Some(SYSTEM_SETTINGS);
    let settings = windows.iter().filter(normal).find(is_settings);
    let front = windows.iter().find(normal).is_some_and(|w| is_settings(&w));
    (settings.map(|w| w.bounds), front)
}

/// The work area of the display that holds most of `window`: the one its middle is on, else the
/// main display's.
pub fn work_of(displays: &[Display], window: Rect) -> Option<Rect> {
    let (x, y) = (
        window.x + window.width / 2.0,
        window.y + window.height / 2.0,
    );
    let holds = |d: &&Display| {
        let b = d.bounds;
        x >= b.x && x < b.x + b.width && y >= b.y && y < b.y + b.height
    };
    let display = (displays.iter().find(holds)).or_else(|| displays.iter().find(|d| d.main));
    display.or(displays.first()).map(|d| d.work)
}

/// Where the panel goes for the system's `window` on a display whose work area is `work`, in global
/// points (origin at the top left of the main display, y down): as wide as the window allows,
/// centred under it, or inside its bottom edge where the display has no room under it.
pub fn place(window: Rect, work: Rect) -> Rect {
    let width = (window.width - 2.0 * INSET).clamp(MIN_WIDTH, MAX_WIDTH);
    let left = window.x + (window.width - width) / 2.0;
    let x = left.min(work.x + work.width - width).max(work.x);
    let below = window.y + window.height + GAP;
    let y = if below + HEIGHT <= work.y + work.height {
        below
    } else {
        (window.y + window.height - HEIGHT - INSET).max(work.y)
    };
    Rect::new(x, y, width, HEIGHT)
}

/// What the panel does after one look at the page.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Step {
    /// At this frame (global points), shown when the system's window is in front, else hidden.
    Show { frame: Rect, front: bool },
    /// The system's window is not in sight (yet): hidden.
    Hide,
    /// The permission is on: say so where the panel is.
    On,
    /// Leave.
    End,
}

/// One page followed: since when, when its window was seen last and when it was found on.
#[derive(Clone, Copy, Debug)]
pub struct Watch {
    began: Instant,
    seen: Instant,
    on: Option<Instant>,
}

impl Watch {
    pub fn new(now: Instant) -> Self {
        Self {
            began: now,
            seen: now,
            on: None,
        }
    }

    /// The step for one look at `now`: the system's window and whether it is in front, where the
    /// panel would go for it, and whether the permission is on.
    pub fn step(&mut self, now: Instant, at: Option<(Rect, bool)>, granted: bool) -> Step {
        if granted {
            let since = *self.on.get_or_insert(now);
            return if now.duration_since(since) >= ON_FOR {
                Step::End
            } else {
                Step::On
            };
        }
        if now.duration_since(self.began) >= LONGEST {
            return Step::End;
        }
        match at {
            Some((frame, front)) => {
                self.seen = now;
                Step::Show { frame, front }
            }
            None if now.duration_since(self.seen) >= GONE => Step::End,
            None => Step::Hide,
        }
    }
}

#[cfg(not(target_os = "macos"))]
pub use attach::attach;
#[cfg(target_os = "macos")]
pub use follow::attach;

#[cfg(not(target_os = "macos"))]
mod attach {
    use std::sync::Arc;

    use desk_core::Core;

    use crate::pump::Pump;

    /// Only macOS's settings take an app dragged into their lists: nothing to guide elsewhere.
    pub fn attach(_core: &Arc<Core>, _pump: &Pump) {}
}

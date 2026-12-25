//! Computer use: see and operate every application on this computer, and report and request the OS
//! permissions that takes.
//!
//! - `Computer` is the platform: permissions (TCC), displays, windows, screenshots, the
//!   accessibility tree (read, find, perform, set), synthesized input and apps. `os()` is macOS
//!   (Accessibility, CGEvent, ScreenCaptureKit, NSWorkspace) or Windows (UI Automation, SendInput,
//!   GDI); elsewhere every call answers `unsupported`. `front` is what an app shows in front (its
//!   window title, selection, page and document, ADR 0615). `fake::FakeComputer` records calls and returns scripted screens and trees.
//!   `steps` writes a task as steps by app, role and title, and `watch` turns looks at the
//!   person's work into them (ADR 0851). `page` is the text of the page an app shows (ADR 0898).
//! - `Control` is the only way to act. Every action passes a caller-supplied `Guard` first (the
//!   core's approval flow, ADR 0078), then the `StopFlag` and the input `RateLimit`, one action at
//!   a time. A `Computer`'s acting methods take a `Permit`, which only `Control` can make.
//! - The pure parts (the AX walk and its `Budget`, the element finder, Unicode chunking for
//!   CGEvent, key chords) live in their own modules and are tested on every OS.
//!
//! Who may call what is decided above this crate; here nothing checks a Desk grant. Calls return
//! desk-sys's `Error { code, message }` with the bridge's codes: `permission_denied` when the OS
//! permission is missing or the guard refused, `cancelled` when the stop flag ended an action.
//! Coordinates are global points with the origin at the top left of the main display.
pub const NAME: &str = env!("CARGO_PKG_NAME");

pub use desk_sys::{Error, ErrorCode};

pub mod apps;
pub mod ax;
mod computer;
mod control;
pub mod fake;
#[cfg(any(target_os = "macos", test))]
mod forward;
pub mod front;
mod geometry;
pub mod gesture;
pub mod input;
mod inside;
pub mod keys;
#[cfg(target_os = "linux")]
mod linux;
#[cfg(target_os = "macos")]
mod macos;
pub mod open;
mod pace;
mod page;
pub mod permissions;
pub mod picture;
pub mod screen;
pub mod steps;
pub mod text;
#[cfg(any(target_os = "macos", test))]
mod unseen;
#[cfg(not(any(target_os = "macos", target_os = "linux", target_os = "windows")))]
mod unsupported;
pub mod visit;
pub mod watch;
/// The Windows driver; its pure parts (key codes, roles, integrity levels) build and test everywhere.
mod windows;

pub use computer::{Computer, Focus, Permit, os};
pub use control::{Action, Control, Done, Guard, Hands, HandsState, Place, Stride, Verdict};
pub use geometry::{Point, Rect};
pub use inside::Inside;
pub use pace::{Clock, RateLimit, StopFlag, SystemClock};
pub use page::{Page, page};

pub(crate) fn invalid(message: impl Into<String>) -> Error {
    Error::new(ErrorCode::InvalidParams, message)
}

pub(crate) fn not_found(message: impl Into<String>) -> Error {
    Error::new(ErrorCode::NotFound, message)
}

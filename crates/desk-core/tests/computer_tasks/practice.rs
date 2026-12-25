//! The practice window and what holds it (`crates/desk-computer/tests/practice.rs`).

#[cfg(target_os = "macos")]
#[path = "../../../desk-computer/tests/practice/appkit.rs"]
pub mod appkit;
#[cfg(target_os = "linux")]
#[path = "../../../desk-computer/tests/practice/display.rs"]
pub mod display;
#[cfg(any(target_os = "linux", target_os = "macos"))]
#[path = "../../../desk-computer/tests/practice/ring.rs"]
pub mod ring;
#[path = "../../../desk-computer/tests/practice/run.rs"]
pub mod run;
#[path = "../../../desk-computer/tests/practice/seen.rs"]
pub mod seen;
#[cfg(any(target_os = "linux", target_os = "macos"))]
#[path = "../../../desk-computer/tests/practice/shown.rs"]
pub mod shown;
#[cfg(target_os = "linux")]
#[path = "../../../desk-computer/tests/practice/stack.rs"]
pub mod stack;
#[path = "../../../desk-computer/tests/practice/window.rs"]
pub mod window;
#[cfg(target_os = "linux")]
#[path = "../../../desk-computer/tests/practice/x11.rs"]
pub mod x11;

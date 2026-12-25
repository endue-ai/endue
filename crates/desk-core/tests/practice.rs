//! Eris's own calls, all the way: `computer.*` through the core and this computer's own driver into
//! a practice window of another process, which writes down what reached it (ADR 0900). What the
//! core promises on the fake (`tests/computer.rs`) is seen to hold on a real screen: a press is
//! told by what it changed, a window that came between is not pressed, a paste leaves the clipboard
//! as it was, only the window the person chose is seen and pressed.
//!
//! Where and when it runs is as `crates/desk-computer/tests/practice.rs` says, whose window it
//! uses: a display of its own on Linux, only when asked on a Mac.
#![cfg_attr(
    not(any(target_os = "linux", target_os = "macos")),
    allow(dead_code, reason = "there is no window for the checks to use")
)]

#[path = "practice/acts.rs"]
mod acts;
#[cfg(target_os = "macos")]
#[path = "../../desk-computer/tests/practice/appkit.rs"]
mod appkit;
#[cfg(target_os = "macos")]
#[path = "practice/controls.rs"]
mod controls;
#[path = "practice/desk.rs"]
mod desk;
#[cfg(target_os = "linux")]
#[path = "../../desk-computer/tests/practice/display.rs"]
mod display;
#[cfg(target_os = "linux")]
#[path = "practice/displays.rs"]
mod displays;
#[path = "../../desk-computer/tests/practice/home.rs"]
mod home;
#[path = "practice/limits.rs"]
mod limits;
#[cfg(any(target_os = "linux", target_os = "macos"))]
#[path = "../../desk-computer/tests/practice/ring.rs"]
mod ring;
#[path = "../../desk-computer/tests/practice/run.rs"]
mod run;
#[path = "../../desk-computer/tests/practice/seen.rs"]
mod seen;
#[cfg(any(target_os = "linux", target_os = "macos"))]
#[path = "../../desk-computer/tests/practice/shown.rs"]
mod shown;
#[cfg(target_os = "linux")]
#[path = "../../desk-computer/tests/practice/stack.rs"]
mod stack;
mod support;
#[path = "../../desk-computer/tests/practice/table.rs"]
mod table;
#[path = "practice/times.rs"]
mod times;
#[path = "../../desk-computer/tests/practice/window.rs"]
mod window;
#[cfg(target_os = "linux")]
#[path = "../../desk-computer/tests/practice/x11.rs"]
mod x11;

use std::process::ExitCode;

fn main() -> ExitCode {
    if window::is_the_window() {
        return run::the_window();
    }
    let asked = run::Asked::read();
    if let Some(end) = run::somewhere_safe(&asked) {
        return end;
    }
    let mut checks = acts::CHECKS.to_vec();
    checks.extend(limits::CHECKS);
    #[cfg(target_os = "macos")]
    checks.extend(controls::CHECKS);
    #[cfg(target_os = "linux")]
    checks.extend(displays::CHECKS);
    if asked.on_purpose {
        checks.extend(times::CHECKS);
    }
    asked.run(&checks, desk::Desk::start, desk::Desk::again)
}

//! Real clicks, drags, turns of the wheel and keys, sent by this computer's own driver to a
//! practice window that writes down what reached it (ADR 0900): the window is this program started
//! once more, so it gets what an app of another process gets.
//!
//! On Linux it runs on a display of its own (`Xvfb`), away from the session of whoever runs the
//! tests, and says so in one line where that is not installed. A Mac has one pointer for all, so
//! there it runs only when asked, `just practice`, and acts in its own window alone. It has no
//! window for Windows (`docs/qa/computer-use-windows.md` is run by hand). Asked for, it ends with
//! how long each act took (`docs/qa/computer-latency.md`).
#![cfg_attr(
    not(any(target_os = "linux", target_os = "macos")),
    allow(dead_code, reason = "there is no window for the checks to use")
)]

#[cfg(target_os = "macos")]
#[path = "practice/appkit.rs"]
mod appkit;
#[cfg(target_os = "linux")]
#[path = "practice/display.rs"]
mod display;
#[path = "practice/driver.rs"]
mod driver;
#[path = "practice/home.rs"]
mod home;
#[cfg(target_os = "macos")]
#[path = "practice/inside.rs"]
mod inside;
#[cfg(target_os = "macos")]
#[path = "practice/interface.rs"]
mod interface;
#[path = "practice/looking.rs"]
mod looking;
#[path = "practice/pointer.rs"]
mod pointer;
#[cfg(any(target_os = "linux", target_os = "macos"))]
#[path = "practice/ring.rs"]
mod ring;
#[path = "practice/run.rs"]
mod run;
#[path = "practice/seen.rs"]
mod seen;
#[cfg(any(target_os = "linux", target_os = "macos"))]
#[path = "practice/shown.rs"]
mod shown;
#[cfg(target_os = "linux")]
#[path = "practice/stack.rs"]
mod stack;
#[path = "practice/table.rs"]
mod table;
#[path = "practice/times.rs"]
mod times;
#[path = "practice/typing.rs"]
mod typing;
#[path = "practice/window.rs"]
mod window;
#[cfg(target_os = "linux")]
#[path = "practice/x11.rs"]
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
    let mut checks = pointer::CHECKS.to_vec();
    checks.extend(typing::CHECKS);
    checks.extend(looking::CHECKS);
    #[cfg(target_os = "macos")]
    checks.extend(interface::CHECKS);
    #[cfg(target_os = "macos")]
    checks.extend(inside::CHECKS);
    if asked.on_purpose {
        checks.extend(times::CHECKS);
    }
    asked.run(&checks, driver::Practice::start, driver::Practice::again)
}

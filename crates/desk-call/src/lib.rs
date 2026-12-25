//! The telephone calls Eris makes for the person (ADR 0966), from their own number through their
//! iPhone. `number` decides what is never called; `Calls` makes one call at a time over a `Line` and
//! ends it when nobody answers or it runs too long; what is said in a call is the runtime's
//! (packages/runtime/src/calls), which alone reaches this through call.*.
//!
//! The boot makes [`Calls`] over a [`CoreDesk`] and attaches it with `Core::set_calls`.

use std::process::ExitCode;
use std::sync::Arc;

mod calls;
mod clock;
mod desk;
pub mod fake;
mod helper;
mod line;
#[cfg(target_os = "macos")]
mod mac;
mod mic;
mod none;
pub mod number;
mod panel;
mod phone;
mod spot;
mod words;

pub use calls::{Calls, Options};
pub use desk::{CoreDesk, Desk};
pub use helper::{Helper, Start};
pub use line::{Line, Look};
pub use mic::Mic;
pub use none::NoLine;
pub use phone::{Dial, Phone, Waits};

/// This computer's line: the person's iPhone through their Mac, else none.
pub fn os() -> Arc<dyn Line> {
    #[cfg(target_os = "macos")]
    return mac::line();
    #[cfg(not(target_os = "macos"))]
    Arc::new(NoLine)
}

/// Be her voice's process when this program was started as one (`helper`), and answer how it ended;
/// `None` when it was not. A program that makes calls asks this before anything else.
pub fn voice_process() -> Option<ExitCode> {
    let mut args = std::env::args_os().skip(1);
    if args.next()? != helper::VOICE_ARG {
        return None;
    }
    #[cfg(target_os = "macos")]
    let done = {
        use desk_sys::audio::own;
        own::serve(own::NAME, own::UID, std::io::stdin(), std::io::stdout()).is_ok()
    };
    #[cfg(not(target_os = "macos"))]
    let done = false;
    Some(if done {
        ExitCode::SUCCESS
    } else {
        ExitCode::FAILURE
    })
}

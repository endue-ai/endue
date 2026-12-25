//! The system's arrow, hidden while the desk draws a light in its place (ADR 0925). macOS lets the
//! app in front hide it. To one that is not in front the window server listens only while that app's
//! connection says it sets the cursor from the background; the desk says so for as long as the arrow
//! is hidden and no longer. The hide is that connection's, so it should end with the process, however
//! that ends; Apple does not say so, and `tests/macos.rs` has it to watch by hand.
//!
//! That switch is in no public interface: its two functions are looked up by name while the desk
//! runs. Where one is missing nothing is hidden, and the arrow stays beside the light.

use std::ffi::{CStr, c_char, c_int, c_void};
use std::sync::{Mutex, OnceLock};

use objc2_core_foundation::{CFBoolean, CFString};
use objc2_core_graphics::{CGDisplayHideCursor, CGDisplayShowCursor, CGError, CGMainDisplayID};

use crate::{Error, ErrorCode};

/// The process's connection to the window server, one for all its threads.
type Connection = c_int;
type Mine = unsafe extern "C" fn() -> Connection;
type Say = unsafe extern "C" fn(Connection, Connection, *const CFString, *const CFBoolean) -> c_int;

/// What the connection says while the arrow is hidden from behind another app.
const FROM_BEHIND: &str = "SetsCursorInBackground";

/// Whether the desk has it hidden now. The system counts hides, so each has one show.
static HIDDEN: Mutex<bool> = Mutex::new(false);

struct Switch {
    mine: Mine,
    say: Say,
}

impl Switch {
    /// Both functions, where this system has them.
    fn found() -> Option<&'static Switch> {
        static SWITCH: OnceLock<Option<Switch>> = OnceLock::new();
        let find = || {
            let (mine, say) = (
                named(c"_CGSDefaultConnection")?,
                named(c"CGSSetConnectionProperty")?,
            );
            // SAFETY: both are C functions of CoreGraphics with these signatures.
            Some(unsafe {
                Switch {
                    mine: std::mem::transmute::<*mut c_void, Mine>(mine),
                    say: std::mem::transmute::<*mut c_void, Say>(say),
                }
            })
        };
        SWITCH.get_or_init(find).as_ref()
    }

    fn say_behind(&self, on: bool) -> Result<(), Error> {
        let (key, value) = (CFString::from_static_str(FROM_BEHIND), CFBoolean::new(on));
        // SAFETY: a call that takes nothing, then one with the process's own connection twice and
        // two live CoreFoundation objects.
        let answer = unsafe {
            let mine = (self.mine)();
            (self.say)(mine, mine, &*key, value)
        };
        match answer {
            0 => Ok(()),
            code => Err(failed(code)),
        }
    }
}

/// A function of what the process has loaded, by its name.
fn named(name: &CStr) -> Option<*mut c_void> {
    // SAFETY: a lookup by a NUL-terminated name.
    let found = unsafe { libc::dlsym(libc::RTLD_DEFAULT, name.as_ptr().cast::<c_char>()) };
    (!found.is_null()).then_some(found)
}

fn failed(code: c_int) -> Error {
    let message = format!("macOS did not change the pointer (CGError {code})");
    Error::new(ErrorCode::IoError, message)
}

/// Show the arrow or hide it. Asked for what it already is, it does nothing.
pub(super) fn show(show: bool) -> Result<(), Error> {
    let mut hidden = HIDDEN.lock().unwrap_or_else(|e| e.into_inner());
    if *hidden != show {
        return Ok(());
    }
    let Some(switch) = Switch::found() else {
        return Err(Error::new(
            ErrorCode::Unsupported,
            "this macOS lets no app behind another hide the pointer",
        ));
    };
    if show {
        let shown = CGDisplayShowCursor(CGMainDisplayID());
        if shown != CGError::Success {
            return Err(failed(shown.0));
        }
        *hidden = false;
        // The arrow is back; the desk's own cursors stay its windows' again.
        return switch.say_behind(false);
    }
    switch.say_behind(true)?;
    let gone = CGDisplayHideCursor(CGMainDisplayID());
    if gone != CGError::Success {
        let _ = switch.say_behind(false);
        return Err(failed(gone.0));
    }
    *hidden = true;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Nothing is hidden here: a Mac has one pointer for all, the person's.
    #[test]
    fn this_macos_has_the_switch_and_an_arrow_that_shows_stays_as_it_is() {
        let switch = Switch::found().expect("both functions");
        // SAFETY: it takes nothing; none is answered outside a window server's session.
        if unsafe { (switch.mine)() } != 0 {
            switch.say_behind(true).unwrap();
            switch.say_behind(false).unwrap();
        }
        show(true).unwrap();
        assert!(!*HIDDEN.lock().unwrap());
    }
}

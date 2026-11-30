//! A panic put into a method on purpose: by the tests, and in development builds by the command
//! `compositor_panic` (`compositor_window/commands.rs`). A release build never looks.

use std::sync::Mutex;
use std::sync::atomic::{AtomicBool, Ordering};

/// The next call of `method` (`Block::method`) panics, for `browser` if it names one.
struct Fault {
    method: String,
    browser: Option<i32>,
}

#[derive(Default)]
pub(crate) struct Faults {
    any: AtomicBool,
    next: Mutex<Option<Fault>>,
}

impl Faults {
    /// Have the next call of `method` panic, once.
    pub fn set(&self, method: &str, browser: Option<i32>) {
        let method = format!("::{method}");
        *self.next.lock().unwrap_or_else(|e| e.into_inner()) = Some(Fault { method, browser });
        self.any.store(true, Ordering::Release);
    }

    /// Whether a fault is set.
    pub fn any(&self) -> bool {
        cfg!(debug_assertions) && self.any.load(Ordering::Acquire)
    }

    /// Whether this call of `at` for `browser` is the one to panic. No later call is.
    pub fn due(&self, at: &str, browser: Option<i32>) -> bool {
        if !self.any() {
            return false;
        }
        let mut next = self.next.lock().unwrap_or_else(|e| e.into_inner());
        let due = next.as_ref().is_some_and(|fault| {
            at.ends_with(&fault.method) && (fault.browser.is_none() || fault.browser == browser)
        });
        if due {
            *next = None;
            self.any.store(false, Ordering::Release);
        }
        due
    }
}

/// The panic itself.
#[expect(
    clippy::panic,
    reason = "a check asks for it, in a test or a development build"
)]
pub(super) fn panic() {
    panic!("a check asked this callback to panic");
}

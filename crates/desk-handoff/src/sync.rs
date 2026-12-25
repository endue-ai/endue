//! The mutex and the condition variable the queue is made of: the standard library's, or under
//! `cfg(loom)` the model checker's.

use std::time::Instant;

#[cfg(loom)]
pub use loom::sync::{Condvar, Mutex, MutexGuard};
#[cfg(not(loom))]
pub use std::sync::{Condvar, Mutex, MutexGuard};

/// Wait for `wake`.
pub fn wait<'a, T>(wake: &Condvar, held: MutexGuard<'a, T>) -> MutexGuard<'a, T> {
    wake.wait(held).unwrap_or_else(|e| e.into_inner())
}

/// Wait until `at`, or until `wake` is told and `over` holds.
#[cfg(not(loom))]
pub fn wait_until<'a, T>(
    _lock: &'a Mutex<T>,
    wake: &Condvar,
    held: MutexGuard<'a, T>,
    at: Instant,
    over: impl Fn(&T) -> bool,
) -> MutexGuard<'a, T> {
    let left = at.saturating_duration_since(Instant::now());
    wake.wait_timeout_while(held, left, |held| !over(held))
        .unwrap_or_else(|e| e.into_inner())
        .0
}

/// The model checker has no clock, so the wait may end at any moment: the lock is let go and taken
/// again, and the other threads do as much or as little in between as they can.
#[cfg(loom)]
pub fn wait_until<'a, T>(
    lock: &'a Mutex<T>,
    _wake: &Condvar,
    held: MutexGuard<'a, T>,
    _at: Instant,
    _over: impl Fn(&T) -> bool,
) -> MutexGuard<'a, T> {
    drop(held);
    lock.lock().unwrap_or_else(|e| e.into_inner())
}

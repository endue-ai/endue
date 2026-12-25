//! The process's stdout and stderr never make it wait (feature `stdio`, ADR 0731).
//!
//! A write to a pipe whose reader has stopped reading waits for as long as the reader does: forever,
//! when whoever started the process has gone and nothing drains the pipe. Every thread that prints
//! then waits with it, holding what it holds: on 2026-12-13 a desk froze whole when its stderr pipe
//! filled, because CEF's IO thread and every bridge worker were waiting to print a line.
//!
//! [`relay`] puts a pipe of its own in place of each of the two, and two threads of its own between
//! that pipe and where the output went before: one always drains the pipe into memory, the other
//! writes from memory to the old place, and only that one waits for it. What does not fit in memory
//! (`ROOM`) is left out, and counted in a line when the old place reads again. The processes the desk
//! starts inherit the new pipes, so their output never makes them wait either.
//!
//! A regular file or `/dev/null` is let be: a write there does not wait for a reader. On Windows
//! nothing is relayed.

use std::time::Duration;

/// How many bytes wait at most for the old place, per stream.
pub const ROOM: usize = 1 << 20;

/// Relay stdout and stderr, once per process. Returns how many of the two are relayed now.
pub fn relay() -> usize {
    imp::relay()
}

/// Wait at most `limit` for what was printed to reach where it goes, for the end of the process.
/// Returns whether all of it did.
pub fn flush(limit: Duration) -> bool {
    imp::flush(limit)
}

#[cfg(unix)]
#[path = "stdio/unix.rs"]
mod imp;

#[cfg(not(unix))]
mod imp {
    pub fn relay() -> usize {
        0
    }

    pub fn flush(_limit: std::time::Duration) -> bool {
        true
    }
}

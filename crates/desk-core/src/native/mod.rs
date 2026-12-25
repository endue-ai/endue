//! Native apps (#59, ADR 0154): kind `native` is a program per OS that the desk runs as a process
//! of its own. The core decides whether an app may start and what starting it runs (`launch.rs`),
//! starts the process with its two connections, confined to what the app was granted where the
//! system confines (`confine.rs`, ADR 0590), and watches it end (`process.rs`), and serves its
//! bridge connection on the wire of `desk.sock` with the app as the caller, whatever the process
//! sends (`bridge.rs`), each event for it alone (`events.rs`). The surface connection is the
//! shell's: it speaks `specs/surface` with the compositor. A connection is a Unix socket pair on
//! Unix and a duplex named pipe on Windows (`pipe.rs`, ADR 0494).

mod confine;
#[cfg(any(unix, windows, test))]
mod events;
mod launch;

#[cfg(any(unix, windows))]
mod bridge;
#[cfg(windows)]
mod pipe;
#[cfg(unix)]
mod process;
#[cfg(windows)]
#[path = "process_windows.rs"]
mod process;
#[cfg(not(any(unix, windows)))]
#[path = "unsupported.rs"]
mod process;

pub use launch::{DEFAULT_GRACE, NativeLaunch, platform, program_for};
#[cfg(windows)]
pub use pipe::Pipe;
pub use process::NativeProcess;

/// One end of a native app's connection.
#[cfg(unix)]
pub(crate) type Stream = std::os::unix::net::UnixStream;
#[cfg(windows)]
pub(crate) type Stream = pipe::Pipe;

pub(crate) use launch::problems;

/// How a native app's process ended.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Exit {
    /// It exited with this code.
    Code(i32),
    /// A signal ended it (Unix): 9 is `SIGKILL`.
    Signal(i32),
}

/// A native app's process ended: how, and whether the desk had asked it to stop.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Ended {
    pub exit: Exit,
    /// The desk asked it to stop (`stop`, `kill`): the end is no death.
    pub asked: bool,
}

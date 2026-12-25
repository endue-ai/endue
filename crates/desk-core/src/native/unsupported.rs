//! A native app's process on a system with neither Unix sockets nor Windows' named pipes:
//! starting one fails, so its surface reports `launch-failed`.

use std::io;
use std::sync::Arc;

use super::{Ended, NativeLaunch};
use crate::handler::Core;

/// Why a native app cannot start on this platform.
pub const UNSUPPORTED: &str =
    "native apps need a Unix socket pair or a Windows named pipe, which this system has neither of";

/// A running native app: never on this platform.
pub struct NativeProcess {
    pid: u32,
}

impl NativeProcess {
    pub fn start(
        _core: &Arc<Core>,
        _launch: &NativeLaunch,
        _extra: &[(String, String)],
        _ended: impl FnOnce(Ended) + Send + 'static,
    ) -> io::Result<NativeProcess> {
        Err(io::Error::new(io::ErrorKind::Unsupported, UNSUPPORTED))
    }

    pub fn pid(&self) -> u32 {
        self.pid
    }

    pub fn has_ended(&self) -> bool {
        true
    }

    pub fn stop(&self) {}

    pub fn kill(&self) {}
}

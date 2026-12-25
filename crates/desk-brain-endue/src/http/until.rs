//! A read that waits for as long as its request may take, and ends at once when nobody wants the
//! answer any more: the connection closes, so the server stops the work too (ADR 1008).

use std::io::{self, Read};
use std::net::TcpStream;
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, Instant};

/// How often a waiting read looks whether it is still wanted.
const LOOK: Duration = Duration::from_millis(50);

pub(super) struct Until {
    stream: TcpStream,
    stop: Arc<AtomicBool>,
    /// How long the server may stay silent.
    silent: Duration,
}

impl Until {
    pub(super) fn new(
        stream: TcpStream,
        stop: Arc<AtomicBool>,
        silent: Duration,
    ) -> io::Result<Self> {
        stream.set_read_timeout(Some(LOOK.min(silent)))?;
        Ok(Self {
            stream,
            stop,
            silent,
        })
    }
}

impl Read for Until {
    fn read(&mut self, buf: &mut [u8]) -> io::Result<usize> {
        let since = Instant::now();
        loop {
            if self.stop.load(Ordering::SeqCst) {
                return Err(stopped());
            }
            match self.stream.read(buf) {
                // The two kinds a read that waited its time ends in, by the system.
                Err(error)
                    if matches!(
                        error.kind(),
                        io::ErrorKind::WouldBlock | io::ErrorKind::TimedOut
                    ) =>
                {
                    if since.elapsed() >= self.silent {
                        return Err(io::ErrorKind::TimedOut.into());
                    }
                }
                done => return done,
            }
        }
    }
}

pub(super) fn stopped() -> io::Error {
    io::Error::new(io::ErrorKind::ConnectionAborted, "stopped")
}

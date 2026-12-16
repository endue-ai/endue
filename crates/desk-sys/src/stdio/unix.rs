//! The relay on Unix: `dup2` puts a pipe of the process's own on fd 1 and 2.

use std::collections::VecDeque;
use std::fs::File;
use std::io::{self, Read, Write};
use std::os::fd::{AsRawFd, BorrowedFd, RawFd};
use std::os::unix::fs::{FileTypeExt, MetadataExt};
use std::sync::{Arc, Condvar, Mutex, MutexGuard, OnceLock, PoisonError};
use std::time::{Duration, Instant};

use super::ROOM;

/// How much the drain reads, and the writer writes, at a time.
const CHUNK: usize = 64 * 1024;

/// The streams relayed in this process.
static RELAYED: OnceLock<Vec<Arc<Stream>>> = OnceLock::new();

pub fn relay() -> usize {
    RELAYED
        .get_or_init(|| {
            [(1, "stdout"), (2, "stderr")]
                .into_iter()
                .filter_map(|(fd, name)| relay_one(fd, name).ok().flatten())
                .collect()
        })
        .len()
}

pub fn flush(limit: Duration) -> bool {
    let Some(streams) = RELAYED.get() else {
        return true;
    };
    let began = Instant::now();
    streams
        .iter()
        .all(|stream| stream.flush(limit.saturating_sub(began.elapsed())))
}

/// One stream between its pipe and where it went before.
struct Stream {
    state: Mutex<Waiting>,
    changed: Condvar,
    /// The pipe's end the drain reads.
    drain: RawFd,
}

#[derive(Default)]
struct Waiting {
    bytes: VecDeque<u8>,
    /// Bytes that found no room since the writer last said so.
    left_out: u64,
    /// The writer holds bytes it has not written yet.
    writing: bool,
}

impl Stream {
    fn lock(&self) -> MutexGuard<'_, Waiting> {
        self.state.lock().unwrap_or_else(PoisonError::into_inner)
    }

    /// Move what waits in the pipe into memory, as much as there is room for, and count the rest.
    /// It reads with the state locked, so `flush` never sees bytes that are in neither place.
    /// Returns false when the pipe has closed.
    fn drain(&self, pipe: &mut impl Read, buf: &mut [u8]) -> bool {
        let mut state = self.lock();
        let open = match pipe.read(buf) {
            Ok(0) => false,
            Ok(n) => {
                let room = ROOM.saturating_sub(state.bytes.len()).min(n);
                state.bytes.extend(&buf[..room]);
                state.left_out += u64::try_from(n - room).unwrap_or(u64::MAX);
                true
            }
            Err(why) => matches!(
                why.kind(),
                io::ErrorKind::WouldBlock | io::ErrorKind::Interrupted
            ),
        };
        drop(state);
        self.changed.notify_all();
        open
    }

    /// The next bytes to write, with a line first when some were left out. Waits for them.
    fn next(&self) -> Vec<u8> {
        let mut state = self.lock();
        while state.bytes.is_empty() && state.left_out == 0 {
            state = self
                .changed
                .wait(state)
                .unwrap_or_else(PoisonError::into_inner);
        }
        let mut out = Vec::new();
        if state.left_out > 0 {
            let note = format!(
                "\nendue: {} bytes of output were left out, because nothing read them\n",
                state.left_out
            );
            out.extend_from_slice(note.as_bytes());
            state.left_out = 0;
        }
        let take = state.bytes.len().min(CHUNK);
        out.extend(state.bytes.drain(..take));
        state.writing = true;
        out
    }

    fn written(&self) {
        self.lock().writing = false;
        self.changed.notify_all();
    }

    fn flush(&self, limit: Duration) -> bool {
        let began = Instant::now();
        let mut state = self.lock();
        // Bytes still in the pipe are not in memory yet: the drain has them next.
        while state.writing || !state.bytes.is_empty() || in_pipe(self.drain) > 0 {
            let left = limit.saturating_sub(began.elapsed());
            if left.is_zero() {
                return false;
            }
            state = self
                .changed
                .wait_timeout(state, left.min(Duration::from_millis(10)))
                .unwrap_or_else(PoisonError::into_inner)
                .0;
        }
        true
    }
}

/// Relay `fd`, unless it is closed, a regular file or `/dev/null`.
fn relay_one(fd: RawFd, name: &str) -> io::Result<Option<Arc<Stream>>> {
    // What Rust holds for stdout goes before the pipe changes.
    let _ = io::stdout().flush();
    let before = File::from(borrowed(fd).try_clone_to_owned()?);
    let meta = before.metadata()?;
    if meta.file_type().is_file() || is_null(&meta) {
        return Ok(None);
    }
    let (mut drain, pipe) = io::pipe()?;
    let drain_fd = drain.as_raw_fd();
    nonblocking(drain_fd)?;
    replace(pipe.as_raw_fd(), fd)?;
    drop(pipe);
    let stream = Arc::new(Stream {
        state: Mutex::default(),
        changed: Condvar::new(),
        drain: drain_fd,
    });
    let kept = Arc::clone(&stream);
    std::thread::Builder::new()
        .name(format!("desk-{name}-drain"))
        .spawn(move || {
            let mut buf = vec![0; CHUNK];
            while readable(drain_fd) && kept.drain(&mut drain, &mut buf) {}
        })?;
    let sent = Arc::clone(&stream);
    std::thread::Builder::new()
        .name(format!("desk-{name}-write"))
        .spawn(move || {
            let mut to = before;
            loop {
                let bytes = sent.next();
                // Only this thread waits for the old place. Where it is gone, the bytes go too.
                let _ = to.write_all(&bytes);
                sent.written();
            }
        })?;
    Ok(Some(stream))
}

fn is_null(meta: &std::fs::Metadata) -> bool {
    meta.file_type().is_char_device()
        && std::fs::metadata("/dev/null").is_ok_and(|null| null.rdev() == meta.rdev())
}

#[allow(unsafe_code)]
fn borrowed(fd: RawFd) -> BorrowedFd<'static> {
    // SAFETY: fd 1 and 2 stay open for the life of the process; a closed one fails the clone.
    unsafe { BorrowedFd::borrow_raw(fd) }
}

/// Wait until the pipe whose read end is `fd` has bytes, or has closed.
#[allow(unsafe_code)]
fn readable(fd: RawFd) -> bool {
    let mut poll = libc::pollfd {
        fd,
        events: libc::POLLIN,
        revents: 0,
    };
    loop {
        // SAFETY: one pollfd, for the drain's own descriptor.
        let n = unsafe { libc::poll(&mut poll, 1, -1) };
        if n >= 0 {
            return true;
        }
        if io::Error::last_os_error().kind() != io::ErrorKind::Interrupted {
            return false;
        }
    }
}

/// The drain's end reads without waiting: it reads only with the state locked. The pipe is this
/// process's own, so nobody else's descriptor changes.
#[allow(unsafe_code)]
fn nonblocking(fd: RawFd) -> io::Result<()> {
    // SAFETY: F_GETFL and F_SETFL on the drain's own open descriptor.
    let flags = unsafe { libc::fcntl(fd, libc::F_GETFL) };
    if flags < 0 || unsafe { libc::fcntl(fd, libc::F_SETFL, flags | libc::O_NONBLOCK) } < 0 {
        return Err(io::Error::last_os_error());
    }
    Ok(())
}

/// How many bytes wait in the pipe whose read end is `fd`.
#[allow(unsafe_code)]
fn in_pipe(fd: RawFd) -> usize {
    let mut n: libc::c_int = 0;
    // SAFETY: FIONREAD writes one int; `fd` is the drain's, open for the life of the process.
    if unsafe { libc::ioctl(fd, libc::FIONREAD, &mut n) } < 0 {
        return 0;
    }
    usize::try_from(n).unwrap_or(0)
}

#[allow(unsafe_code)]
fn replace(with: RawFd, fd: RawFd) -> io::Result<()> {
    // SAFETY: both are open descriptors; dup2 closes `fd` and makes it a copy of `with` at once.
    if unsafe { libc::dup2(with, fd) } < 0 {
        return Err(io::Error::last_os_error());
    }
    Ok(())
}

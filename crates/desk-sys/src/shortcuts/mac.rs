//! macOS's `/usr/bin/shortcuts` (ADR 0640): one fixed program by its full path, no shell. The only
//! values that reach it are a shortcut's identifier, checked to be a UUID, as its own argument, and
//! the input's text on stdin. A run that takes longer than [`Mac::limit`], or whose [`Stop`] is
//! raised, is stopped. It compiles
//! everywhere so its arguments are checked on every platform; `os()` hands it out on macOS only.

use std::io::{Read, Write};
use std::process::{Child, Command, Stdio};
use std::thread;
use std::time::{Duration, Instant};

use super::{
    PROGRAM, Ran, Shortcut, Shortcuts, Stop, is_identifier, list_args, output_of, parse_list,
    run_args, stopped,
};
use crate::{Error, ErrorCode};

/// How long a listing may take.
const LIST_LIMIT: Duration = Duration::from_secs(20);
/// How often a run is checked for its end.
const POLL: Duration = Duration::from_millis(50);
/// What is read of a program's output at most; the rest is left unread.
const READ_MAX: u64 = 64 * 1024;

/// macOS's Shortcuts through its own program.
#[derive(Debug, Clone, Copy)]
pub struct Mac {
    /// How long a run may take before it is stopped.
    pub limit: Duration,
}

impl Default for Mac {
    fn default() -> Self {
        Self {
            limit: Duration::from_secs(60),
        }
    }
}

impl Shortcuts for Mac {
    fn list(&self) -> Result<Vec<Shortcut>, Error> {
        let printed = run(&list_args(), None, LIST_LIMIT, &Stop::new())?;
        Ok(parse_list(&String::from_utf8_lossy(&printed)))
    }

    fn run(&self, id: &str, input: Option<&str>, stop: &Stop) -> Result<Ran, Error> {
        if !is_identifier(id) {
            let why = format!("{id} is not a shortcut's identifier");
            return Err(Error::new(ErrorCode::InvalidParams, why));
        }
        if stop.raised() {
            return Err(stopped());
        }
        let printed = run(&run_args(id, input.is_some()), input, self.limit, stop)?;
        Ok(Ran {
            output: output_of(&printed),
        })
    }
}

/// Run the program with `args`, `input` on its stdin, and answer what it printed on stdout. A
/// failure is `io_error` with the first line it wrote on stderr.
fn run(
    args: &[String],
    input: Option<&str>,
    limit: Duration,
    stop: &Stop,
) -> Result<Vec<u8>, Error> {
    let failed = |e: std::io::Error| Error::new(ErrorCode::IoError, format!("{PROGRAM}: {e}"));
    let mut child = Command::new(PROGRAM)
        .args(args)
        .stdin(if input.is_some() {
            Stdio::piped()
        } else {
            Stdio::null()
        })
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(failed)?;
    if let (Some(text), Some(mut stdin)) = (input, child.stdin.take()) {
        // Dropped after writing, so the program sees the end of its input.
        stdin.write_all(text.as_bytes()).map_err(failed)?;
    }
    let out = reader(child.stdout.take());
    let err = reader(child.stderr.take());
    let status = wait(&mut child, limit, stop)?;
    let (stdout, stderr) = (joined(out), joined(err));
    if status.success() {
        return Ok(stdout);
    }
    let said = String::from_utf8_lossy(&stderr);
    let line = said.lines().map(str::trim).find(|l| !l.is_empty());
    let why = line.unwrap_or("it ended in failure");
    Err(Error::new(ErrorCode::IoError, format!("{PROGRAM}: {why}")))
}

fn reader(pipe: Option<impl Read + Send + 'static>) -> Option<thread::JoinHandle<Vec<u8>>> {
    let pipe = pipe?;
    Some(thread::spawn(move || {
        let mut bytes = Vec::new();
        let mut pipe = pipe;
        let _ = (&mut pipe).take(READ_MAX).read_to_end(&mut bytes);
        // The rest is drained unread, so a program that prints much never blocks on its pipe.
        let _ = std::io::copy(&mut pipe, &mut std::io::sink());
        bytes
    }))
}

fn joined(handle: Option<thread::JoinHandle<Vec<u8>>>) -> Vec<u8> {
    handle.and_then(|h| h.join().ok()).unwrap_or_default()
}

/// Wait for `child` to end, stopping it past `limit` (`timeout`) or when `stop` is raised
/// (`cancelled`).
fn wait(
    child: &mut Child,
    limit: Duration,
    stop: &Stop,
) -> Result<std::process::ExitStatus, Error> {
    let start = Instant::now();
    loop {
        match child.try_wait() {
            Ok(Some(status)) => return Ok(status),
            Ok(None) if stop.raised() => {
                let _ = child.kill();
                let _ = child.wait();
                return Err(stopped());
            }
            Ok(None) if start.elapsed() < limit => thread::sleep(POLL),
            Ok(None) => {
                let _ = child.kill();
                let _ = child.wait();
                let why = format!("{PROGRAM} took longer than {} s", limit.as_secs());
                return Err(Error::new(ErrorCode::Timeout, why));
            }
            Err(e) => return Err(Error::new(ErrorCode::IoError, format!("{PROGRAM}: {e}"))),
        }
    }
}

//! One run of a fixed outside program, by its full path and with no shell, that may take only so
//! long and ends at once when its [`Stop`] is raised. What it prints is read to a limit and the rest
//! drained unread, so a program that prints much never blocks on its pipe. Shortcuts (ADR 0640)
//! and the desk's app scripts (ADR 0761) both run this way; each reads the result its own way.

use std::io::{Read, Write};
use std::path::Path;
use std::process::{Child, Command, ExitStatus, Stdio};
use std::thread;
use std::time::{Duration, Instant};

use crate::stop::Stop;

/// How often a run is checked for its end.
const POLL: Duration = Duration::from_millis(50);

/// What a run that ended by itself left.
#[derive(Debug)]
pub(crate) struct Ended {
    pub(crate) status: ExitStatus,
    pub(crate) stdout: Vec<u8>,
    pub(crate) stderr: Vec<u8>,
}

/// Why a run gave no [`Ended`].
#[derive(Debug)]
pub(crate) enum Unended {
    /// The program did not start, or could not be waited for.
    Failed(std::io::Error),
    /// It took longer than its limit and was stopped.
    TimedOut,
    /// Its stop was raised.
    Stopped,
}

/// Run `program` with `args`, `input` on its stdin, until it ends, `limit` passes or `stop` is
/// raised. At most `read_max` bytes of each of stdout and stderr are kept.
pub(crate) fn run(
    program: &Path,
    args: &[String],
    input: Option<&[u8]>,
    limit: Duration,
    stop: &Stop,
    read_max: u64,
) -> Result<Ended, Unended> {
    if stop.raised() {
        return Err(Unended::Stopped);
    }
    let mut child = Command::new(program)
        .args(args)
        .stdin(if input.is_some() {
            Stdio::piped()
        } else {
            Stdio::null()
        })
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(Unended::Failed)?;
    if let (Some(bytes), Some(mut stdin)) = (input, child.stdin.take()) {
        // Dropped after writing, so the program sees the end of its input.
        if let Err(e) = stdin.write_all(bytes) {
            let _ = child.kill();
            let _ = child.wait();
            return Err(Unended::Failed(e));
        }
    }
    let out = reader(child.stdout.take(), read_max);
    let err = reader(child.stderr.take(), read_max);
    let status = wait(&mut child, limit, stop)?;
    Ok(Ended {
        status,
        stdout: joined(out),
        stderr: joined(err),
    })
}

fn reader(
    pipe: Option<impl Read + Send + 'static>,
    read_max: u64,
) -> Option<thread::JoinHandle<Vec<u8>>> {
    let pipe = pipe?;
    Some(thread::spawn(move || {
        let mut bytes = Vec::new();
        let mut pipe = pipe;
        let _ = (&mut pipe).take(read_max).read_to_end(&mut bytes);
        // The rest is drained unread, so a program that prints much never blocks on its pipe.
        let _ = std::io::copy(&mut pipe, &mut std::io::sink());
        bytes
    }))
}

fn joined(handle: Option<thread::JoinHandle<Vec<u8>>>) -> Vec<u8> {
    handle.and_then(|h| h.join().ok()).unwrap_or_default()
}

/// Wait for `child` to end, stopping it past `limit` or when `stop` is raised.
fn wait(child: &mut Child, limit: Duration, stop: &Stop) -> Result<ExitStatus, Unended> {
    let start = Instant::now();
    loop {
        match child.try_wait() {
            Ok(Some(status)) => return Ok(status),
            Ok(None) if stop.raised() => {
                let _ = child.kill();
                let _ = child.wait();
                return Err(Unended::Stopped);
            }
            Ok(None) if start.elapsed() < limit => thread::sleep(POLL),
            Ok(None) => {
                let _ = child.kill();
                let _ = child.wait();
                return Err(Unended::TimedOut);
            }
            Err(e) => return Err(Unended::Failed(e)),
        }
    }
}

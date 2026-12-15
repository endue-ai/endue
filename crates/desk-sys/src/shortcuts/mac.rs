//! macOS's `/usr/bin/shortcuts` (ADR 0640): one fixed program by its full path, no shell. The only
//! values that reach it are a shortcut's identifier, checked to be a UUID, as its own argument, and
//! the input's text on stdin. A run that takes longer than [`Mac::limit`], or whose [`Stop`] is
//! raised, is stopped. It compiles
//! everywhere so its arguments are checked on every platform; `os()` hands it out on macOS only.

use std::path::Path;
use std::time::Duration;

use super::{
    PROGRAM, Ran, Shortcut, Shortcuts, Stop, is_identifier, list_args, output_of, parse_list,
    run_args, stopped,
};
use crate::limited::{self, Unended};
use crate::{Error, ErrorCode};

/// How long a listing may take.
const LIST_LIMIT: Duration = Duration::from_secs(20);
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
    let input = input.map(str::as_bytes);
    let ended = match limited::run(Path::new(PROGRAM), args, input, limit, stop, READ_MAX) {
        Ok(ended) => ended,
        Err(Unended::Stopped) => return Err(stopped()),
        Err(Unended::TimedOut) => {
            let why = format!("{PROGRAM} took longer than {} s", limit.as_secs());
            return Err(Error::new(ErrorCode::Timeout, why));
        }
        Err(Unended::Failed(e)) => {
            return Err(Error::new(ErrorCode::IoError, format!("{PROGRAM}: {e}")));
        }
    };
    if ended.status.success() {
        return Ok(ended.stdout);
    }
    let said = String::from_utf8_lossy(&ended.stderr);
    let line = said.lines().map(str::trim).find(|l| !l.is_empty());
    let why = line.unwrap_or("it ended in failure");
    Err(Error::new(ErrorCode::IoError, format!("{PROGRAM}: {why}")))
}

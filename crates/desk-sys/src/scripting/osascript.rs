//! macOS's `/usr/bin/osascript` (ADR 0765): one fixed program by its full path, no shell, and only
//! the desk's own scripts. A script's source and its params, as JSON, are its arguments; what it
//! prints is its answer. It compiles everywhere, and `program` can be another program, so the runs
//! are checked on every platform with a stand-in; `os()` hands it out on macOS only, where
//! [`Scripting::consent`] asks macOS itself.

use std::path::PathBuf;

use serde_json::Value;

use super::{App, Consent, PROGRAM, Script, Scripting, Stop, answer_of, failure_of, run_args};
use crate::limited::{self, Unended};
use crate::{Error, ErrorCode};

/// The scripts, run by osascript.
#[derive(Debug, Clone)]
pub struct Osascript {
    /// The program that runs them: osascript, or a stand-in in tests.
    pub program: PathBuf,
}

impl Default for Osascript {
    fn default() -> Self {
        Self {
            program: PathBuf::from(PROGRAM),
        }
    }
}

impl Scripting for Osascript {
    fn consent(&self, app: App, ask: bool) -> Result<Consent, Error> {
        #[cfg(target_os = "macos")]
        {
            super::consent::determine(app, ask)
        }
        #[cfg(not(target_os = "macos"))]
        {
            let _ = ask;
            let why = format!("{} is on macOS only", app.name());
            Err(Error::new(ErrorCode::Unsupported, why))
        }
    }

    fn run(&self, script: &Script, params: &Value, stop: &Stop) -> Result<Value, Error> {
        let args = run_args(script, params);
        // One byte past the most an answer may be, so a longer one is seen as such.
        let read_max = u64::try_from(super::MAX_OUTPUT).map_or(u64::MAX, |n| n.saturating_add(1));
        let ended = limited::run(&self.program, &args, None, script.limit, stop, read_max);
        let ended = match ended {
            Ok(ended) => ended,
            Err(Unended::Stopped) => {
                let why = format!("{} was stopped before it finished", script.id);
                return Err(Error::new(ErrorCode::Cancelled, why));
            }
            Err(Unended::TimedOut) => {
                let why = format!(
                    "{} took longer than {} s",
                    script.id,
                    script.limit.as_secs()
                );
                return Err(Error::new(ErrorCode::Timeout, why));
            }
            Err(Unended::Failed(e)) => {
                let why = format!("{}: {e}", self.program.display());
                return Err(Error::new(ErrorCode::IoError, why));
            }
        };
        if !ended.status.success() {
            return Err(failure_of(&String::from_utf8_lossy(&ended.stderr)));
        }
        answer_of(&ended.stdout)
    }

    fn launch(&self, app: App) -> Result<(), Error> {
        #[cfg(target_os = "macos")]
        {
            // macOS's own opener, by the app's bundle id, in the background (-g).
            let opened = std::process::Command::new("/usr/bin/open")
                .args(["-g", "-b", app.bundle()])
                .status()
                .map_err(|e| Error::new(ErrorCode::IoError, format!("/usr/bin/open: {e}")))?;
            if opened.success() {
                return Ok(());
            }
            let why = format!("macOS could not open {}", app.name());
            Err(Error::new(ErrorCode::NotFound, why))
        }
        #[cfg(not(target_os = "macos"))]
        {
            let why = format!("{} is on macOS only", app.name());
            Err(Error::new(ErrorCode::Unsupported, why))
        }
    }
}

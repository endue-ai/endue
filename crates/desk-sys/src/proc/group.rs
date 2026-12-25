//! A program and all it starts, as one process group it leads (`SpawnOptions::group`): a signal
//! reaches every one of them, and what the program left running when it ended ends too. A program
//! that makes a group or a session of its own has left it.
// The OS's group signals have no safe wrapper in std.
#![allow(unsafe_code)]

use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use super::Signal;
use crate::Error;

/// How long what a program left running has to end by itself once asked.
const LEFT: Duration = Duration::from_secs(1);
/// How often to look whether it has.
const LOOK: Duration = Duration::from_millis(20);

pub(super) struct Group {
    leader: u32,
    /// Its programs have ended: its number may be another's from now on, and is not signalled.
    over: Mutex<bool>,
}

impl Group {
    /// The group the process `leader` leads.
    pub(super) fn led_by(leader: u32) -> Arc<Self> {
        Arc::new(Self {
            leader,
            over: Mutex::new(false),
        })
    }

    /// Send `signal` to every program of it that still runs.
    pub(super) fn signal(&self, signal: Signal) -> Result<(), Error> {
        let over = self.over.lock().unwrap_or_else(|p| p.into_inner());
        if !*over {
            send(self.leader, Some(signal)).map_err(|err| Error::io(&err, "kill"))?;
        }
        Ok(())
    }

    /// The leader has ended: end what it left running, asked first. Waits until that is done.
    pub(super) fn end(&self) {
        let until = Instant::now() + LEFT;
        let mut left = matches!(send(self.leader, Some(Signal::Term)), Ok(true));
        while left && Instant::now() < until {
            std::thread::sleep(LOOK);
            left = matches!(send(self.leader, None), Ok(true));
        }
        let mut over = self.over.lock().unwrap_or_else(|p| p.into_inner());
        if left {
            let _ = send(self.leader, Some(Signal::Kill));
        }
        *over = true;
    }
}

/// Send `signal` to the group, or only ask whether any of it runs: false when none does.
#[cfg(unix)]
fn send(leader: u32, signal: Option<Signal>) -> std::io::Result<bool> {
    let number = match signal {
        None => 0,
        Some(Signal::Term) => libc::SIGTERM,
        Some(Signal::Kill) => libc::SIGKILL,
        Some(Signal::Int) => libc::SIGINT,
        Some(Signal::Hup) => libc::SIGHUP,
    };
    let Ok(group) = libc::pid_t::try_from(leader) else {
        return Ok(false);
    };
    // SAFETY: killpg takes plain integers; a group that is gone answers ESRCH.
    if unsafe { libc::killpg(group, number) } == 0 {
        return Ok(true);
    }
    let err = std::io::Error::last_os_error();
    match err.raw_os_error() {
        // EPERM: macOS says so of a group whose programs have all ended but are not reaped yet.
        Some(libc::ESRCH | libc::EPERM) => Ok(false),
        _ => Err(err),
    }
}

/// Windows has no groups to signal: its own `taskkill` ends a program with all it started. Once the
/// leader has ended nothing tells what it left, so it is asked while the leader runs.
#[cfg(not(unix))]
fn send(leader: u32, signal: Option<Signal>) -> std::io::Result<bool> {
    if signal.is_none() {
        return Ok(false);
    }
    let ended = std::process::Command::new("taskkill")
        .args(["/PID", &leader.to_string(), "/T", "/F"])
        .stdin(std::process::Stdio::null())
        .stdout(std::process::Stdio::null())
        .stderr(std::process::Stdio::null())
        .status()?;
    Ok(ended.success())
}

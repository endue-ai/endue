//! A run's program as the OS knows it (ADR 0580): started without a shell, its input closed, its
//! output and errors in files of the run's own, in a process group of its own and holding none of
//! the desk's descriptors, so the desk ending (a quit, a crash, an update) neither ends it nor breaks
//! a pipe under it, and a desk started again finds its ports free. It is named by its
//! process id and the time it started: a desk that starts again, or stops it, first checks that the
//! process with that id is still the program and has not ended, so an id the OS gave away again is
//! never taken for it (Linux `/proc/<pid>/stat`, macOS `proc_pidinfo`, Windows `GetProcessTimes`;
//! elsewhere no start time is known and a program the desk did not start is never taken for one).
// The OS's process calls (signals, process information) have no safe wrapper in std.
#![allow(unsafe_code)]

use std::fs::File;
use std::io;
use std::path::Path;
use std::process::{Child, Command, Stdio};

use serde::{Deserialize, Serialize};

/// A program the desk started for a run.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub(crate) struct Program {
    pub(crate) pid: u32,
    /// When it started, as the OS counts it here; None where the OS does not say.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub(crate) start: Option<u64>,
}

/// What a stop sends: ask the program to end, then end it.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Signal {
    Term,
    Kill,
}

/// What one run starts.
pub(crate) struct Launch<'a> {
    pub(crate) program: &'a Path,
    pub(crate) args: &'a [String],
    pub(crate) cwd: &'a Path,
    /// The PATH it gets, when the desk sets one.
    pub(crate) path: Option<&'a str>,
    /// More variables, after PATH: a confined run's (ADR 0590).
    pub(crate) env: &'a [(String, String)],
    pub(crate) out: File,
    pub(crate) err: File,
}

/// Start the program; the child, for its exit, and the program as it is named from now on.
pub(crate) fn spawn(launch: Launch<'_>) -> io::Result<(Child, Program)> {
    let mut command = Command::new(launch.program);
    command
        .args(launch.args)
        .current_dir(launch.cwd)
        // Nothing is ever written to an agent program: one that reads its input to the end would
        // otherwise wait as long as the desk runs.
        .stdin(Stdio::null())
        .stdout(Stdio::from(launch.out))
        .stderr(Stdio::from(launch.err));
    if let Some(path) = launch.path {
        command.env("PATH", path);
    }
    command.envs(launch.env.iter().map(|(key, value)| (key, value)));
    own_group(&mut command);
    standard_descriptors_only(&mut command);
    let child = command.spawn()?;
    let pid = child.id();
    Ok((
        child,
        Program {
            pid,
            start: start_of(pid),
        },
    ))
}

impl Program {
    /// Whether the process with this id is still this program and has not ended. A program whose
    /// start time the OS does not give is never known to be the one.
    pub(crate) fn alive(&self) -> bool {
        self.start.is_some() && start_of(self.pid) == self.start
    }

    /// Send `signal`, only while the process with this id is still this program.
    pub(crate) fn signal(&self, signal: Signal) {
        if self.alive() {
            send(self.pid, signal);
        }
    }
}

#[cfg(unix)]
fn own_group(command: &mut Command) {
    use std::os::unix::process::CommandExt as _;
    command.process_group(0);
}

#[cfg(windows)]
fn own_group(command: &mut Command) {
    use std::os::windows::process::CommandExt as _;
    use windows_sys::Win32::System::Threading::CREATE_NEW_PROCESS_GROUP;
    command.creation_flags(CREATE_NEW_PROCESS_GROUP);
}

#[cfg(not(any(unix, windows)))]
fn own_group(_command: &mut Command) {}

/// Give the program none of the desk's descriptors but the standard three, as they are listed just
/// before its start. Those Rust opens are close-on-exec, but not those CEF opens (its DevTools port
/// and the connections to it, among others): a program that outlived the desk with them would keep
/// that port from the desk started again.
#[cfg(unix)]
fn standard_descriptors_only(command: &mut Command) {
    use std::os::unix::process::CommandExt as _;
    let open = open_descriptors();
    // SAFETY: runs in the child between fork and exec, and calls only fcntl, which is
    // async-signal-safe, on descriptor numbers listed before the fork.
    unsafe {
        command.pre_exec(move || {
            for &fd in &open {
                libc::fcntl(fd, libc::F_SETFD, libc::FD_CLOEXEC);
            }
            Ok(())
        });
    }
}

/// Windows passes a child only the handles marked inheritable: nothing is changed here.
#[cfg(not(unix))]
fn standard_descriptors_only(_command: &mut Command) {}

/// The descriptors this process holds above the standard three, as the OS lists them.
#[cfg(unix)]
fn open_descriptors() -> Vec<libc::c_int> {
    std::fs::read_dir("/dev/fd")
        .into_iter()
        .flatten()
        .filter_map(|entry| entry.ok()?.file_name().to_str()?.parse().ok())
        .filter(|fd| *fd > 2)
        .collect()
}

#[cfg(unix)]
fn send(pid: u32, signal: Signal) {
    let number = match signal {
        Signal::Term => libc::SIGTERM,
        Signal::Kill => libc::SIGKILL,
    };
    if let Ok(pid) = libc::pid_t::try_from(pid) {
        // SAFETY: kill takes plain integers; a process that is gone answers ESRCH.
        unsafe {
            libc::kill(pid, number);
        }
    }
}

/// Windows has no signals: each one ends the process, as `desk_sys::proc` does.
#[cfg(windows)]
fn send(pid: u32, _signal: Signal) {
    use windows_sys::Win32::Foundation::CloseHandle;
    use windows_sys::Win32::System::Threading::{OpenProcess, PROCESS_TERMINATE, TerminateProcess};
    // SAFETY: the handle is checked before use and closed once.
    unsafe {
        let handle = OpenProcess(PROCESS_TERMINATE, 0, pid);
        if !handle.is_null() {
            TerminateProcess(handle, 1);
            CloseHandle(handle);
        }
    }
}

#[cfg(not(any(unix, windows)))]
fn send(_pid: u32, _signal: Signal) {}

/// When the process `pid` started (clock ticks since boot), unless it is gone or a zombie.
#[cfg(target_os = "linux")]
fn start_of(pid: u32) -> Option<u64> {
    let stat = std::fs::read_to_string(format!("/proc/{pid}/stat")).ok()?;
    // The name in parentheses may hold spaces and parentheses: the fields follow the last one.
    let fields: Vec<&str> = stat[stat.rfind(')')? + 1..].split_whitespace().collect();
    // The state (field 3) comes first; starttime is field 22.
    if matches!(fields.first(), Some(&("Z" | "X" | "x"))) {
        return None;
    }
    fields.get(19)?.parse().ok()
}

/// When the process `pid` started (microseconds since the epoch), unless it is gone or a zombie.
#[cfg(target_os = "macos")]
fn start_of(pid: u32) -> Option<u64> {
    /// A zombie's status (`SZOMB`, sys/proc.h).
    const ZOMBIE: u32 = 5;
    let pid = libc::c_int::try_from(pid).ok()?;
    let size = libc::c_int::try_from(std::mem::size_of::<libc::proc_bsdinfo>()).ok()?;
    // SAFETY: the buffer is a zeroed proc_bsdinfo of the size passed; the call writes at most it.
    let (read, info) = unsafe {
        let mut info: libc::proc_bsdinfo = std::mem::zeroed();
        let buffer = std::ptr::addr_of_mut!(info).cast::<libc::c_void>();
        let read = libc::proc_pidinfo(pid, libc::PROC_PIDTBSDINFO, 0, buffer, size);
        (read, info)
    };
    if read != size || info.pbi_status == ZOMBIE {
        return None;
    }
    Some(info.pbi_start_tvsec * 1_000_000 + info.pbi_start_tvusec)
}

/// When the process `pid` was created (100 ns since 1601), unless it has exited.
#[cfg(windows)]
fn start_of(pid: u32) -> Option<u64> {
    use windows_sys::Win32::Foundation::{CloseHandle, FILETIME, STILL_ACTIVE};
    use windows_sys::Win32::System::Threading::{
        GetExitCodeProcess, GetProcessTimes, OpenProcess, PROCESS_QUERY_LIMITED_INFORMATION,
    };
    let zero = || FILETIME {
        dwLowDateTime: 0,
        dwHighDateTime: 0,
    };
    let (mut created, mut exited, mut kernel, mut user) = (zero(), zero(), zero(), zero());
    let mut code = 0u32;
    // SAFETY: the handle is checked before use and closed once; the out values are plain.
    let (running, timed) = unsafe {
        let handle = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid);
        if handle.is_null() {
            return None;
        }
        let running = GetExitCodeProcess(handle, &mut code) != 0
            && i64::from(code) == i64::from(STILL_ACTIVE);
        let timed = GetProcessTimes(handle, &mut created, &mut exited, &mut kernel, &mut user) != 0;
        CloseHandle(handle);
        (running, timed)
    };
    (running && timed)
        .then(|| (u64::from(created.dwHighDateTime) << 32) | u64::from(created.dwLowDateTime))
}

#[cfg(not(any(target_os = "linux", target_os = "macos", windows)))]
fn start_of(_pid: u32) -> Option<u64> {
    None
}

#[cfg(all(test, any(target_os = "linux", target_os = "macos")))]
mod tests {
    use super::*;

    #[test]
    fn a_program_is_its_id_and_start_time_until_it_ended() {
        let launch = Launch {
            program: Path::new("/bin/sleep"),
            args: &["30".to_owned()],
            cwd: Path::new("/"),
            path: None,
            env: &[],
            out: tempfile::tempfile().unwrap(),
            err: tempfile::tempfile().unwrap(),
        };
        let (mut child, program) = spawn(launch).unwrap();
        assert!(program.start.is_some());
        assert!(program.alive());
        let other = Program {
            start: program.start.map(|s| s + 1),
            ..program
        };
        assert!(!other.alive());
        // Another start time is another process: it is never signalled.
        other.signal(Signal::Kill);
        assert!(program.alive());
        program.signal(Signal::Kill);
        child.wait().unwrap();
        assert!(!program.alive());
    }

    #[test]
    fn a_program_holds_none_of_the_desks_descriptors() {
        use std::os::fd::AsRawFd as _;
        // A descriptor the desk holds that is not close-on-exec, as the sockets CEF opens are.
        let held = tempfile::NamedTempFile::new().unwrap();
        // SAFETY: dup of a descriptor this test owns; the copy is closed below.
        let fd = unsafe { libc::dup(held.as_file().as_raw_fd()) };
        assert!(fd > 2);
        let out = tempfile::NamedTempFile::new().unwrap();
        let check = format!("if [ -e /dev/fd/{fd} ]; then echo held; else echo closed; fi");
        let launch = Launch {
            program: Path::new("/bin/sh"),
            args: &["-c".to_owned(), check],
            cwd: Path::new("/"),
            path: None,
            env: &[],
            out: out.reopen().unwrap(),
            err: tempfile::tempfile().unwrap(),
        };
        let (mut child, _) = spawn(launch).unwrap();
        child.wait().unwrap();
        // SAFETY: closes the copy made above, once.
        unsafe {
            libc::close(fd);
        }
        assert_eq!(
            std::fs::read_to_string(out.path()).unwrap().trim(),
            "closed"
        );
    }
}

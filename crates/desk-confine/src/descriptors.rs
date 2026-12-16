//! What a program the desk starts holds of the desk's own: the standard three descriptors and
//! nothing else. Those Rust opens are close-on-exec, but not those CEF opens (its DevTools port and
//! the connections to it, among others): a program that outlived the desk with them, an agent's run
//! (ADR 0580) or the `log stream` that hears a confinement's refusals, would keep that port from
//! the desk started again.
// fcntl has no safe wrapper in std.
#![allow(unsafe_code)]

use std::process::Command;

/// Start `command`'s program with none of this process's descriptors but the standard three, as
/// they are listed just before its start.
#[cfg(unix)]
pub fn standard_only(command: &mut Command) {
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
pub fn standard_only(_command: &mut Command) {}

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

#[cfg(all(test, unix))]
mod tests {
    use super::standard_only;
    use std::process::{Command, Stdio};

    /// Whether a shell started from `command`'s settings still has descriptor `fd`.
    fn holds(fd: libc::c_int, keep_standard_only: bool) -> bool {
        let check = format!("if [ -e /dev/fd/{fd} ]; then echo held; else echo closed; fi");
        let mut command = Command::new("/bin/sh");
        command.args(["-c", &check]).stdout(Stdio::piped());
        if keep_standard_only {
            standard_only(&mut command);
        }
        let out = command.output().unwrap();
        String::from_utf8_lossy(&out.stdout).trim() == "held"
    }

    #[test]
    fn a_program_holds_none_of_the_desks_descriptors() {
        // A descriptor the desk holds that is not close-on-exec, as the sockets CEF opens are.
        let mut ends = [0; 2];
        // SAFETY: pipe writes two descriptors into an array of two; both are closed below.
        assert_eq!(unsafe { libc::pipe(ends.as_mut_ptr()) }, 0);
        let fd = ends[0];
        assert!(fd > 2);
        let (inherited, kept) = (holds(fd, false), holds(fd, true));
        // SAFETY: closes the two descriptors pipe made above, once each.
        unsafe {
            libc::close(ends[0]);
            libc::close(ends[1]);
        }
        assert!(inherited, "a plain start passes the descriptor on");
        assert!(!kept, "a start with the standard three only does not");
    }
}

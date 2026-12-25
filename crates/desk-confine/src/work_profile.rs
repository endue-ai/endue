//! The part of a sandbox profile for the programs that work in a folder (ADR 0892): files that hold
//! secrets are neither read nor written unless the person opened them, git's hooks and settings are
//! not changed, and the person's development tools get the services they ask for that hold nobody's
//! data. The wording of the services, the local ports and the sockets follows Codex's profile
//! (Apache-2.0).

use std::fmt::Write as _;
use std::path::PathBuf;

use super::{rule, subpath};
use crate::Work;

/// What development tools ask of the system besides: the name servers, the machine's sleep, the
/// CPU's kind for Java and the shared memory OpenMP registers itself in. Where the user's own
/// temporary folder is they are not told: `com.apple.bsd.dirhelper` tells it, and so does
/// `com.apple.system.opendirectoryd.membership`. Refused both, `mktemp`, `xcrun` and clang keep to
/// `TMPDIR` (measured on macOS 26).
const TOOLS: &str = "(allow mach-lookup
  (global-name \"com.apple.SystemConfiguration.DNSConfiguration\")
  (global-name \"com.apple.PowerManagement.control\"))
(allow iokit-open (iokit-registry-entry-class \"RootDomainUserClient\"))
(allow sysctl-write (sysctl-name \"kern.grade_cputype\"))
(allow ipc-posix-shm-read-data ipc-posix-shm-write-create ipc-posix-shm-write-unlink
  (ipc-posix-name-regex #\"^/__KMP_REGISTERED_LIB_[0-9]+$\"))
";

/// Which of the granted files stay shut, and which of those the person opened.
pub(super) fn folders(work: &Work, tag: &str) -> String {
    let mut out = String::new();
    let all = |paths: &[PathBuf]| -> Vec<String> { paths.iter().map(|p| subpath(p)).collect() };
    let (secrets, open) = work.secrets;
    let mut shut = all(&work.shut);
    if !secrets.is_empty() {
        // An expression for each: all in one would be longer than a profile may hold (`LONGEST`).
        let any: Vec<String> = secrets.iter().map(|one| ending(one)).collect();
        let not = open
            .iter()
            .map(|one| format!(" (require-not {})", ending(one)));
        let not: String = not.collect();
        shut.push(format!(
            "(require-all (require-any {}){not})",
            any.join(" ")
        ));
    }
    let head = format!("deny file-read* file-write* (with message \"{tag}\")");
    rule(&mut out, &head, &shut);
    // That such a file is there is no secret, and a program that lists a folder asks.
    out.push_str("(allow file-read-metadata)\n");
    rule(&mut out, "allow file-read*", &all(&work.open_read));
    let write = all(&work.open_write);
    rule(&mut out, "allow file-read* file-write*", &write);
    out
}

/// The services development tools ask for, sockets in their own folders and local ports when they may
/// have them.
pub(super) fn services(work: &Work) -> String {
    let mut out = TOOLS.to_owned();
    out.push_str("(allow system-socket (socket-domain AF_UNIX))\n");
    let folders = std::iter::once(&work.temp).chain(&work.sockets);
    for folder in folders.map(|folder| subpath(folder)) {
        let _ = writeln!(
            out,
            "(allow network-bind (local unix-socket {folder}))\n\
             (allow network-outbound (remote unix-socket {folder}))"
        );
    }
    if work.local {
        out.push_str(
            "(allow network-bind (local ip \"*:*\"))\n\
             (allow network-inbound (local ip \"localhost:*\"))\n\
             (allow network-outbound (remote ip \"localhost:*\"))\n",
        );
    }
    out
}

/// Whole paths that end with `pattern`, whatever the case of their letters: the disk may not tell
/// `.ENV` from `.env`, and a profile does.
pub(super) fn ending(pattern: &str) -> String {
    let mut any = String::new();
    let mut set = false;
    let mut chars = pattern.chars();
    while let Some(c) = chars.next() {
        match c {
            '\\' => {
                any.push(c);
                any.extend(chars.next());
            }
            '[' | ']' => {
                set = c == '[';
                any.push(c);
            }
            c if c.is_ascii_alphabetic() && !set => {
                let (low, up) = (c.to_ascii_lowercase(), c.to_ascii_uppercase());
                any.extend(['[', low, up, ']']);
            }
            c => any.push(c),
        }
    }
    format!("(regex #\"/({any})$\")")
}

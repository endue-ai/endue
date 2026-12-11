//! The macOS sandbox profile (SBPL) for one confined process, written from its policy. Everything is
//! denied, then the profile allows what a program needs to run at all (its system libraries, its own
//! install folder, a few system services that hold no one's data), the granted folders, its own
//! temporary folder and, when it may use the network, only the local port of its proxy. The denials
//! that no grant lifts come last, because in a profile the last matching rule wins. Every refusal
//! carries the profile's tag, so the system log tells which process was refused.

use std::fmt::Write as _;
use std::path::{Path, PathBuf};

/// What one profile says, as plain data.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Rules {
    /// Absolute path patterns it may read.
    pub read: Vec<String>,
    /// Absolute path patterns it may read and write.
    pub write: Vec<String>,
    /// Folders it may read because its program lives there.
    pub runtime: Vec<PathBuf>,
    /// Its own temporary folder, read and written.
    pub temp: PathBuf,
    /// Never reached, whatever the rest says.
    pub deny: Vec<PathBuf>,
    /// The proxy's local port; None: no network.
    pub proxy_port: Option<u16>,
    /// Put on every refusal, to find them in the system log.
    pub tag: String,
}

/// System folders every program reads to start: libraries, frameworks, the dynamic linker's cache,
/// time zones, `/etc` and the usual install folders. `/Library/Keychains` is denied again below.
const SYSTEM_READ: &[&str] = &[
    "/System",
    "/usr",
    "/bin",
    "/sbin",
    "/Library",
    "/opt",
    "/Applications/Xcode.app",
    "/Library/Developer/CommandLineTools",
    "/private/etc",
    "/private/var/db/timezone",
    "/private/var/db/dyld",
    "/dev",
];

/// System services a program may look up: name resolution of users, notifications, logging, the
/// system configuration and certificate trust. Not the security server, so the keychain stays shut.
const SERVICES: &[&str] = &[
    "com.apple.system.opendirectoryd.libinfo",
    "com.apple.system.notification_center",
    "com.apple.system.logger",
    "com.apple.logd",
    "com.apple.diagnosticd",
    "com.apple.SystemConfiguration.configd",
    "com.apple.trustd.agent",
    "com.apple.trustd",
    "com.apple.CoreServices.coreservicesd",
    "com.apple.lsd.mapdb",
    "com.apple.FontObjectsServer",
    "com.apple.fonts",
];

/// What every user's keychains live under, relative to the home folder.
pub const KEYCHAINS: &str = "Library/Keychains";

/// The profile for `rules`.
pub fn seatbelt(rules: &Rules) -> String {
    let tag = escape(&rules.tag);
    let mut out = String::new();
    let _ = writeln!(out, "(version 1)");
    let _ = writeln!(out, "(deny default (with message \"{tag}\"))");
    out.push_str(
        "(allow process-exec)\n(allow process-fork)\n(allow signal (target same-sandbox))\n\
         (allow process-info* (target same-sandbox))\n(allow sysctl-read)\n\
         (allow ipc-posix-sem)\n(allow ipc-posix-shm-read-data)\n(allow pseudo-tty)\n\
         (allow file-read-metadata)\n",
    );
    out.push_str("(allow mach-lookup");
    for service in SERVICES {
        let _ = write!(out, "\n  (global-name \"{service}\")");
    }
    out.push_str(")\n");
    let system = SYSTEM_READ.iter().map(|p| subpath(Path::new(p)));
    let runtime = rules.runtime.iter().map(|p| subpath(p));
    let read = rules.read.iter().chain(&rules.write).map(|p| filter(p));
    // The root folder itself, not what is in it: dyld reads it as a program starts, and a program
    // refused it is killed before its first line (macOS 26).
    let root = std::iter::once("(literal \"/\")".to_owned());
    let read: Vec<String> = root.chain(system).chain(runtime).chain(read).collect();
    rule(&mut out, "allow file-read*", &read);
    let temp = [subpath(&rules.temp)];
    let devices = ["/dev/null", "/dev/tty", "/dev/zero", "/dev/dtracehelper"]
        .map(|d| format!("(literal \"{d}\")"));
    let write: Vec<String> = temp
        .into_iter()
        .chain(devices)
        .chain(rules.write.iter().map(|p| filter(p)))
        .collect();
    rule(&mut out, "allow file-write*", &write);
    rule(&mut out, "allow file-read*", &[subpath(&rules.temp)]);
    // Every program built with dtrace probes asks `/dev/dtracehelper` once as it starts.
    let ioctl = ["/dev/tty", "/dev/dtracehelper"].map(|d| format!("(literal \"{d}\")"));
    rule(&mut out, "allow file-ioctl", &ioctl);
    if let Some(port) = rules.proxy_port {
        let _ = writeln!(
            out,
            "(allow network-outbound (remote ip \"localhost:{port}\"))"
        );
    }
    let deny: Vec<String> = rules.deny.iter().map(|p| subpath(p)).collect();
    if !deny.is_empty() {
        let _ = write!(out, "(deny file-read* file-write* (with message \"{tag}\")");
        for filter in &deny {
            let _ = write!(out, "\n  {filter}");
        }
        out.push_str(")\n");
    }
    out
}

fn rule(out: &mut String, head: &str, filters: &[String]) {
    if filters.is_empty() {
        return;
    }
    let _ = write!(out, "({head}");
    for filter in filters {
        let _ = write!(out, "\n  {filter}");
    }
    out.push_str(")\n");
}

/// A path pattern as a filter: `/a/**` a subpath, a plain path a literal and its subpath (a granted
/// folder covers what is in it, as a grant of `/a` does), any other wildcard a regex in which `*`
/// stays within one segment and `**` crosses them. The part before the first wildcard is written
/// as the system sees it (`/tmp` is `/private/tmp`).
pub fn filter(pattern: &str) -> String {
    let wild = pattern.find('*');
    match wild {
        None => {
            let path = real(Path::new(pattern));
            format!(
                "(literal \"{0}\") (subpath \"{0}\")",
                escape(&path.to_string_lossy())
            )
        }
        Some(_) if pattern.ends_with("/**") && !pattern[..pattern.len() - 3].contains('*') => {
            subpath(Path::new(&pattern[..pattern.len() - 3]))
        }
        Some(at) => {
            let cut = pattern[..at].rfind('/').map_or(0, |i| i + 1);
            let (fixed, rest) = pattern.split_at(cut);
            let mut fixed = real(Path::new(fixed)).to_string_lossy().into_owned();
            if !fixed.ends_with('/') {
                fixed.push('/');
            }
            format!("(regex #\"^{}{}$\")", regex_text(&fixed), glob_regex(rest))
        }
    }
}

fn subpath(path: &Path) -> String {
    format!("(subpath \"{}\")", escape(&real(path).to_string_lossy()))
}

/// The path as the system sees it, when it exists; as given otherwise.
fn real(path: &Path) -> PathBuf {
    path.canonicalize().unwrap_or_else(|_| path.to_path_buf())
}

fn glob_regex(glob: &str) -> String {
    let mut out = String::new();
    let mut chars = glob.chars().peekable();
    while let Some(c) = chars.next() {
        if c == '*' {
            if chars.peek() == Some(&'*') {
                chars.next();
                out.push_str(".*");
            } else {
                out.push_str("[^/]*");
            }
        } else {
            out.push_str(&regex_text(&c.to_string()));
        }
    }
    out
}

fn regex_text(text: &str) -> String {
    let mut out = String::new();
    for c in text.chars() {
        if "\\.+?()[]{}|^$#\"".contains(c) {
            out.push('\\');
        }
        out.push(c);
    }
    out
}

fn escape(text: &str) -> String {
    text.replace('\\', "\\\\").replace('"', "\\\"")
}

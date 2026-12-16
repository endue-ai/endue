//! Confinement for the programs the desk starts for agents and MCP servers (ADR 0505), Terminal runs
//! agents asked for, local agents' work runs and native apps (ADR 0590): a confined process reads
//! and writes only the folders it was granted and a temporary folder of its own, and connects only to
//! the hosts it was granted, through a proxy the desk runs for it, or to none. The OS enforces it: on
//! macOS the system sandbox (Seatbelt) with a profile written from the grants. Its children are
//! confined with it. Refused reads, writes and connections are reported with their path or host.
//! Elsewhere `availability` answers no isolation: nothing is confined yet, and a program an agent,
//! an MCP server or a routine would start waits for the person to let it run unconfined (ADR 0691).

use std::fmt;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};

pub mod descriptors;
mod launch;
pub mod profile;
pub mod proxy;
pub mod refusals;

#[cfg(target_os = "macos")]
mod monitor;

pub use launch::Confinement;
pub use proxy::Proxy;

/// Whether a host and port may be reached. Asked at every connection, so a revoked grant counts at
/// once.
pub type HostCheck = Arc<dyn Fn(&str, u16) -> bool + Send + Sync>;

/// What a refusal is told to.
pub type OnRefusal = Arc<dyn Fn(Refusal) + Send + Sync>;

/// What a confined process may reach.
#[derive(Clone, Default)]
pub struct Policy {
    /// Absolute path patterns it may read (`*` within a segment, `**` across segments).
    pub read: Vec<String>,
    /// Absolute path patterns it may read and write.
    pub write: Vec<String>,
    /// The hosts it may connect to; None: no network at all.
    pub hosts: Option<HostCheck>,
    /// Folders and files it may never reach, whatever the grants say: the keychains, the desk's own
    /// folder and its socket.
    pub deny: Vec<PathBuf>,
    /// Folders it may read because its program and runtime live there (the program's install folder).
    pub runtime: Vec<PathBuf>,
    /// More system services it may look up by name: the shell's port a native app sends its frames
    /// to.
    pub services: Vec<String>,
    /// The GPU and IOSurface, for a program that draws (a native app).
    pub graphics: bool,
    /// The person's keychains and the security server, for a program that keeps its sign-in there
    /// (Claude Code). Without it they are denied whatever else the policy says.
    pub keychain: bool,
    /// Folders it reads even where `deny` holds them: its own, kept inside the desk's folder.
    pub own: Vec<PathBuf>,
}

impl fmt::Debug for Policy {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("Policy")
            .field("read", &self.read)
            .field("write", &self.write)
            .field("network", &self.hosts.is_some())
            .field("deny", &self.deny)
            .field("runtime", &self.runtime)
            .field("services", &self.services)
            .field("graphics", &self.graphics)
            .field("keychain", &self.keychain)
            .field("own", &self.own)
            .finish()
    }
}

/// How a program the desk starts runs, and for whom (ADR 0590).
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Decision {
    /// Confined to what this caller was granted.
    Confined(String),
    /// This caller was let run it with the person's full rights (`proc:spawn` with `unconfined`).
    Unconfined(String),
    /// Started for the person or an app itself: with the OS user's rights, as before.
    Own,
}

/// What one process is to be confined to: its policy, the person's home folder (whose keychains
/// stay shut unless the policy opens them) and where its refusals go. `start` prepares it for a
/// program, adding the folder the program is installed in.
#[derive(Clone)]
pub struct Confine {
    pub policy: Policy,
    pub home: PathBuf,
    pub on_refusal: OnRefusal,
}

impl fmt::Debug for Confine {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("Confine")
            .field("policy", &self.policy)
            .field("home", &self.home)
            .finish_non_exhaustive()
    }
}

impl Confine {
    /// The confinement for `program`: the policy, with the folder `program` is installed in (and
    /// the app it is inside of, when it is one) to read. `Unsupported` where this system cannot
    /// confine.
    pub fn start(&self, program: &Path) -> std::io::Result<Confinement> {
        let mut policy = self.policy.clone();
        policy.runtime.extend(install_folder(program, &self.home));
        policy.runtime.extend(app_bundle(program));
        Confinement::start(&policy, &self.home, self.on_refusal.clone())
    }
}

/// An access the OS or the proxy refused a confined process.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Refusal {
    Read(PathBuf),
    Write(PathBuf),
    /// A connection, by host name through the proxy or by address from the sandbox.
    Connect {
        host: String,
        port: u16,
    },
    /// Anything else the sandbox refused (an operation and what it named).
    Other(String),
}

impl fmt::Display for Refusal {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::Read(path) => write!(f, "read {}", path.display()),
            Self::Write(path) => write!(f, "write {}", path.display()),
            Self::Connect { host, port } => write!(f, "connect {host}:{port}"),
            Self::Other(what) => write!(f, "{what}"),
        }
    }
}

/// How this system confines a process.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Availability {
    /// The macOS system sandbox.
    Seatbelt,
    /// Nothing yet: a process runs with the OS user's rights (ADR 0002's "no isolation").
    None,
}

impl Availability {
    /// The words for people: what a started process runs under.
    pub fn describe(self) -> &'static str {
        match self {
            Self::Seatbelt => {
                "confined by the macOS sandbox to the folders and hosts it was granted"
            }
            Self::None => {
                "no isolation: this system cannot confine it yet, so it runs with your full rights"
            }
        }
    }
}

/// The macOS program that applies a sandbox profile and then runs the program.
pub const SANDBOX_EXEC: &str = "/usr/bin/sandbox-exec";

/// Set by `pretend_unavailable`: this process answers as a system that cannot confine.
static UNAVAILABLE: AtomicBool = AtomicBool::new(false);

/// How this system confines a process.
pub fn availability() -> Availability {
    if UNAVAILABLE.load(Ordering::Relaxed) {
        return Availability::None;
    }
    if cfg!(target_os = "macos") && Path::new(SANDBOX_EXEC).is_file() {
        Availability::Seatbelt
    } else {
        Availability::None
    }
}

/// From now on this process answers `Availability::None`, as Linux and Windows do today: for tests
/// of what the desk does where nothing confines. It only takes confinement away, never claims it.
#[doc(hidden)]
pub fn pretend_unavailable() {
    UNAVAILABLE.store(true, Ordering::Relaxed);
}

/// The macOS app a program is inside of (`…/Name.app`), whose frameworks and resources it may read.
pub fn app_bundle(program: &Path) -> Option<PathBuf> {
    let program = program
        .canonicalize()
        .unwrap_or_else(|_| program.to_path_buf());
    program
        .ancestors()
        .skip(1)
        .find(|dir| dir.extension().is_some_and(|ext| ext == "app"))
        .map(Path::to_path_buf)
}

/// The folder a program is installed in, which it may read: its own folder, or the one above
/// when that is a `bin` folder (so `lib` beside it is readable too, as for node under nvm). Never
/// `home` or a folder above it: a program in `~/bin` gets `~/bin` alone. Both are compared as the
/// system sees them, so a home reached through a link (macOS's `/var` is `/private/var`) is still
/// one.
pub fn install_folder(program: &Path, home: &Path) -> Option<PathBuf> {
    let program = program
        .canonicalize()
        .unwrap_or_else(|_| program.to_path_buf());
    let home = home.canonicalize().unwrap_or_else(|_| home.to_path_buf());
    let dir = program.parent()?;
    let above = dir
        .parent()
        .filter(|_| dir.file_name().is_some_and(|name| name == "bin"));
    match above {
        Some(above) if !home.starts_with(above) && above.parent().is_some() => {
            Some(above.to_path_buf())
        }
        _ => Some(dir.to_path_buf()),
    }
}

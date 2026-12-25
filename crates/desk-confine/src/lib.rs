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
mod ears;
mod launch;
pub mod leads;
mod paths;
pub mod profile;
pub mod proxy;
pub mod refusals;

#[cfg(target_os = "macos")]
mod monitor;

pub use ears::Ears;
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
    /// Folders it reads and writes even where `deny` holds them: the one folder of an app build
    /// inside the desk's folder (ADR 0952), which is all it works on.
    pub inside: Vec<PathBuf>,
    /// Files and folders it may read but never change, whatever its write grants say: what
    /// another program of the person's runs later outside the confinement (an agent program's
    /// own settings, hooks and extensions; git's hooks and settings). The folders above are not
    /// moved away or removed.
    pub keep: Vec<PathBuf>,
    /// The same, wherever they are, as patterns for the end of a path from a `/`.
    pub keep_ending: &'static [&'static str],
    /// What programs of work in a folder need and are kept from besides; none for any other.
    pub work: Option<Work>,
}

/// The confinement of the programs that work in a folder (ADR 0892), on top of the rest of a policy.
/// They are a person's development tools, so they get the few harmless services those ask for.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Work {
    /// Their temporary folder, kept from one to the next; it is the caller's to make and remove.
    pub temp: PathBuf,
    /// Patterns of the paths that hold secrets, for the end of a path from a `/`, neither read nor
    /// written, and of those among them that are open (`desk_work::secret_patterns`).
    pub secrets: (&'static [&'static str], &'static [&'static str]),
    /// More files that hold secrets, known by what is in them.
    pub shut: Vec<PathBuf>,
    /// Files and folders of those they may read all the same, and write.
    pub open_read: Vec<PathBuf>,
    pub open_write: Vec<PathBuf>,
    /// Folders, besides their temporary one, in which they may listen on a socket and connect to it.
    pub sockets: Vec<PathBuf>,
    /// Whether they may listen on a local port and reach one.
    pub local: bool,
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
            .field("inside", &self.inside)
            .field("keep", &self.keep)
            .field("keep_ending", &self.keep_ending)
            .field("work", &self.work)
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
    /// The reader of the refusals it shares with other programs; none: one of its own.
    pub ears: Option<Arc<Ears>>,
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
        let on_refusal = self.on_refusal.clone();
        Confinement::heard_by(&policy, &self.home, on_refusal, self.ears.as_ref())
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
    real(program)
        .ancestors()
        .skip(1)
        .find(|dir| dir.extension().is_some_and(|ext| ext == "app"))
        .map(Path::to_path_buf)
}

/// What a program reads because it is installed there: the folder it is in, as `installed_in`
/// answers, or itself alone when that folder is too wide to open for it.
pub fn install_folder(program: &Path, home: &Path) -> Option<PathBuf> {
    let program = real(program);
    installed_in(program.parent()?, home).or(Some(program))
}

/// The folder to read for the programs in `dir`: `dir` itself, or the one above when it is a `bin`
/// folder (so `lib` beside it is readable too, as for node under nvm). Never a whole disk, `home` or
/// a folder above it: `/bin` and `~/bin` are read alone, and for `/` or `~` nothing is. Paths are
/// compared as the system sees them, so a home reached through a link (macOS's `/var` is
/// `/private/var`) is still one.
pub fn installed_in(dir: &Path, home: &Path) -> Option<PathBuf> {
    let home = real(home);
    let fits = |folder: &&Path| !too_wide(&real(folder), &home);
    let above = dir.parent().filter(|_| dir.ends_with("bin"));
    let folder = above.filter(fits).or_else(|| Some(dir).filter(fits));
    folder.map(Path::to_path_buf)
}

/// Whether `folder` is a whole disk (macOS mounts the others in `/Volumes`), or has `home` in it.
fn too_wide(folder: &Path, home: &Path) -> bool {
    let disk = |above: &Path| above == Path::new("/Volumes");
    home.starts_with(folder) || folder.parent().is_none_or(disk)
}

fn real(path: &Path) -> PathBuf {
    path.canonicalize().unwrap_or_else(|_| path.to_path_buf())
}

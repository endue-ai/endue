//! The macOS sandbox profile (SBPL) for one confined process, written from its policy. Everything is
//! denied, then the profile allows what a program needs to run at all (its system libraries, its own
//! install folder, a few system services that hold no one's data), the granted folders, its own
//! temporary folder and, when it may use the network, only the local port of its proxy. The denials
//! that no grant lifts come last, because in a profile the last matching rule wins: the paths never
//! reached, the paths never changed, and the folders above both, which are never moved. Every refusal
//! carries the profile's tag, so the system log tells which process was refused.

#[path = "work_profile.rs"]
mod work_profile;

use std::fmt::Write as _;
use std::path::{Path, PathBuf};

use crate::paths::{above, kept_real, real};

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
    /// More system services it may look up by name.
    pub services: Vec<String>,
    /// The GPU and IOSurface (`GRAPHICS`).
    pub graphics: bool,
    /// Keychain folders it may read and write, with the security server; none: the keychain
    /// stays shut.
    pub keychains: Vec<PathBuf>,
    /// Folders it reads past the denials: its own, inside a denied folder.
    pub own: Vec<PathBuf>,
    /// Folders it reads and writes past the denials: an app build's own (`Policy::inside`).
    pub inside: Vec<PathBuf>,
    /// Paths it never changes, whatever it may write around them (`Policy::keep`).
    pub keep: Vec<PathBuf>,
    /// The same by the ends of their paths (`Policy::keep_ending`).
    pub keep_ending: &'static [&'static str],
    /// The rules of programs that work in a folder (`work_profile`).
    pub work: Option<crate::Work>,
}

/// System folders every program reads to start: libraries, frameworks, the dynamic linker's cache,
/// time zones, `/etc` and the usual install folders. Of `/Library` only what programs load from
/// (frameworks, fonts, colour profiles, audio and GPU drivers, the language runtimes' modules), not
/// what other programs keep there (`Application Support`, `Logs`, `Receipts`, `Keychains`).
const SYSTEM_READ: &[&str] = &[
    "/System",
    "/usr",
    "/bin",
    "/sbin",
    "/opt",
    "/Applications/Xcode.app",
    "/Library/Apple",
    "/Library/Frameworks",
    "/Library/Developer/CommandLineTools",
    "/Library/Developer/PrivateFrameworks",
    "/Library/Fonts",
    "/Library/ColorSync",
    "/Library/Audio",
    "/Library/GPUBundles",
    "/Library/Java",
    "/Library/Perl",
    "/Library/Ruby",
    "/Library/TeX",
    "/Library/Managed Preferences",
    "/Library/Preferences/Logging",
    "/private/etc",
    "/private/var/db/timezone",
    "/private/var/db/dyld",
    "/dev/fd",
];

/// System files and devices every program may read: the machine-wide settings at the top of
/// `/Library/Preferences` (not the network's, in its `SystemConfiguration`), and the devices a
/// program uses. A terminal of its own is in `seatbelt`.
const SYSTEM_FILES: &[&str] = &[
    "(regex #\"^/Library/Preferences/[^/]+\\.plist$\")",
    "(literal \"/dev/null\")",
    "(literal \"/dev/zero\")",
    "(literal \"/dev/random\")",
    "(literal \"/dev/urandom\")",
    "(literal \"/dev/tty\")",
    "(literal \"/dev/dtracehelper\")",
    "(literal \"/dev/autofs_nowait\")",
    "(regex #\"^/dev/ttys[0-9]+$\")",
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

/// The services that hold the keychain, for a program that keeps its sign-in there.
const KEYCHAIN_SERVICES: &[&str] = &[
    "com.apple.SecurityServer",
    "com.apple.securityd",
    "com.apple.securityd.xpc",
    "com.apple.secd",
    "com.apple.security.agent",
    "com.apple.security.agent.login",
    "com.apple.ocspd",
];

/// What a program that draws with the GPU opens: the accelerator and IOSurface's user clients (the
/// classes Chromium's GPU process opens), and the Metal compiler, the GPU memory and window
/// server services. Only for a native app (`Rules::graphics`).
const GRAPHICS: &str = "(allow iokit-open
  (iokit-connection \"IOAccelerator\")
  (iokit-user-client-class \"IOAccelerationUserClient\")
  (iokit-user-client-class \"IOSurfaceRootUserClient\")
  (iokit-user-client-class \"IOSurfaceSendRight\")
  (iokit-user-client-class \"IOGPUDeviceUserClient\")
  (iokit-user-client-class \"AGXDeviceUserClient\")
  (iokit-user-client-class \"AGXSharedUserClient\")
  (iokit-user-client-class \"AppleParavirtDeviceUserClient\")
  (iokit-user-client-class \"AppleGraphicsControlClient\")
  (iokit-user-client-class \"AGPMClient\")
  (iokit-user-client-class \"AppleMGPUPowerControlClient\")
  (iokit-user-client-class \"IOFramebufferSharedUserClient\")
  (iokit-user-client-class \"RootDomainUserClient\"))
(allow iokit-get-properties)
(allow mach-lookup
  (xpc-service-name \"com.apple.MTLCompilerService\")
  (global-name \"com.apple.MTLCompilerService\")
  (global-name \"com.apple.cvmsServ\")
  (global-name \"com.apple.gpumemd.source\")
  (global-name \"com.apple.CARenderServer\")
  (global-name \"com.apple.windowserver.active\")
  (global-name \"com.apple.PowerManagement.control\"))
";

/// The most characters of one string in a profile: with a longer one the system loads none of it, and
/// the program does not start ("Error reading string", measured on macOS 26).
pub const LONGEST: usize = 1023;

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
    let keychain = (!rules.keychains.is_empty()).then_some(KEYCHAIN_SERVICES);
    let named = SERVICES
        .iter()
        .chain(keychain.into_iter().flatten())
        .copied();
    for service in named.chain(rules.services.iter().map(String::as_str)) {
        let _ = write!(out, "\n  (global-name \"{}\")", escape(service));
    }
    out.push_str(")\n");
    if rules.graphics {
        out.push_str(GRAPHICS);
    }
    if !rules.keychains.is_empty() {
        // The keychain's own notice that a keychain changed.
        out.push_str(
            "(allow ipc-posix-shm-read* ipc-posix-shm-write-data\n  \
             (ipc-posix-name \"com.apple.AppleDatabaseChanged\"))\n",
        );
    }
    let granted = rules.read.iter().chain(&rules.write).map(|p| filter(p));
    let granted: Vec<String> = granted.collect();
    if let Some(work) = &rules.work {
        // Before the system's own folders and the denials below, which both win over it.
        rule(&mut out, "allow file-read*", &granted);
        let write: Vec<String> = rules.write.iter().map(|p| filter(p)).collect();
        rule(&mut out, "allow file-write*", &write);
        out.push_str(&work_profile::folders(work, &tag));
    }
    let system = SYSTEM_READ.iter().map(|p| subpath(Path::new(p)));
    let runtime = rules.runtime.iter().map(|p| subpath(p));
    let read = granted.into_iter().filter(|_| rules.work.is_none());
    // The root folder itself, not what is in it: dyld reads it as a program starts, and a program
    // refused it is killed before its first line (macOS 26).
    let root = std::iter::once("(literal \"/\")".to_owned());
    let files = SYSTEM_FILES.iter().map(|f| (*f).to_owned());
    let read: Vec<String> = root
        .chain(system)
        .chain(files)
        .chain(runtime)
        .chain(read)
        .collect();
    rule(&mut out, "allow file-read*", &read);
    let temp = [subpath(&rules.temp)];
    let devices = ["/dev/null", "/dev/tty", "/dev/zero", "/dev/dtracehelper"]
        .map(|d| format!("(literal \"{d}\")"));
    let keychains = rules.keychains.iter().map(|p| subpath(p));
    let write: Vec<String> = temp
        .into_iter()
        .chain(devices)
        .chain((rules.write.iter().filter(|_| rules.work.is_none())).map(|p| filter(p)))
        .chain(keychains.clone())
        .collect();
    rule(&mut out, "allow file-write*", &write);
    let read: Vec<String> = std::iter::once(subpath(&rules.temp))
        .chain(keychains)
        .collect();
    rule(&mut out, "allow file-read*", &read);
    // Every program built with dtrace probes asks `/dev/dtracehelper` once as it starts. A program
    // in a terminal sets its modes and reads its size on the terminal it was handed (`ttys<n>`,
    // opened before the sandbox, so not otherwise its), and one may open a terminal of its own.
    let ioctl = ["/dev/tty", "/dev/dtracehelper"].map(|d| format!("(literal \"{d}\")"));
    rule(&mut out, "allow file-ioctl", &ioctl);
    out.push_str("(allow file-ioctl (regex #\"^/dev/ttys[0-9]+$\"))\n");
    out.push_str("(allow file-read* file-write* file-ioctl (literal \"/dev/ptmx\"))\n");
    if let Some(port) = rules.proxy_port {
        let _ = writeln!(
            out,
            "(allow network-outbound (remote ip \"localhost:{port}\"))"
        );
    }
    if let Some(work) = &rules.work {
        out.push_str(&work_profile::services(work));
    }
    let deny: Vec<String> = rules.deny.iter().map(|p| subpath(p)).collect();
    if !deny.is_empty() {
        let _ = write!(out, "(deny file-read* file-write* (with message \"{tag}\")");
        for filter in &deny {
            let _ = write!(out, "\n  {filter}");
        }
        out.push_str(")\n");
    }
    // What another program of the person's runs later stays as it is, after every write grant.
    let kept = rules.keep.iter().map(|p| subpath(&kept_real(p)));
    let mut keep: Vec<String> = kept.collect();
    keep.extend(
        rules
            .keep_ending
            .iter()
            .map(|one| work_profile::ending(one)),
    );
    rule(
        &mut out,
        &format!("deny file-write* (with message \"{tag}\")"),
        &keep,
    );
    // Nor is a folder above a denied or kept path moved away, or a link on the way to one: the
    // system checks paths, so the folder renamed would carry what it holds out from under both
    // rules, and back.
    let above = above(rules.deny.iter().chain(&rules.keep));
    let above: Vec<String> = above.iter().map(|p| literal(p)).collect();
    rule(
        &mut out,
        &format!("deny file-write-unlink (with message \"{tag}\")"),
        &above,
    );
    // Its own folders inside a denied one, read past the denials: the last matching rule wins.
    let own: Vec<String> = rules.own.iter().map(|p| subpath(p)).collect();
    rule(&mut out, "allow file-read*", &own);
    // A build's folder inside a denied one, read and written past the denials, and only it.
    let inside: Vec<String> = rules.inside.iter().map(|p| subpath(p)).collect();
    rule(&mut out, "allow file-read* file-write*", &inside);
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

fn literal(path: &Path) -> String {
    format!("(literal \"{}\")", escape(&path.to_string_lossy()))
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

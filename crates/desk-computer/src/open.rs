//! Opening a document in an app (ADR 0477), never a program. ADR 0047 shows files and never opens
//! them, because a file's default app can be the system running it. Here a file is opened only
//! once it is plainly a document: a regular file, no link, no execute bit, and not of a kind the
//! system runs, opens as an app, mounts or installs. The check runs before anyone is asked and
//! again just before the system is. Nor does a document open in an app whose role is running what
//! it is given, a terminal or a script runner (ADR 0694): there it would run, not show.

use std::fmt;
use std::path::{Path, PathBuf};

use crate::{Error, ErrorCode, invalid};

/// The app a document opens in: the one named, or the default for its type.
#[derive(Debug, Clone, PartialEq, Eq, Hash)]
pub struct Opener {
    pub name: String,
    pub bundle_id: String,
    /// The app's bundle, where the system said.
    pub path: Option<String>,
}

impl fmt::Display for Opener {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(&self.name)
    }
}

/// What each refused extension is, in words. Lowercase, without the dot.
const PROGRAMS: &[(&str, &[&str])] = &[
    (
        "an app",
        &[
            "app", "appimage", "exe", "com", "scr", "pif", "cpl", "msc", "jar",
        ],
    ),
    (
        "a script",
        &[
            "command",
            "sh",
            "bash",
            "zsh",
            "csh",
            "ksh",
            "fish",
            "tool",
            "scpt",
            "applescript",
            "scptd",
            "workflow",
            "bat",
            "cmd",
            "ps1",
            "psm1",
            "vbs",
            "vbe",
            "js",
            "jse",
            "wsf",
            "wsh",
            "hta",
            "reg",
            "terminal",
            "desktop",
            "action",
            "py",
            "pyw",
            "pyc",
            "pyo",
            "pyz",
            "rb",
            "pl",
            "pm",
            "php",
            "lua",
            "tcl",
            "mjs",
            "cjs",
            "vb",
            "ws",
            "wsc",
            "sct",
            "scf",
            "psd1",
            "ps1xml",
            "psc1",
            "msh",
            "msh1",
            "msh2",
            "mshxml",
            "inf",
            "run",
            "application",
            "appref-ms",
            "xbap",
            "gadget",
            "settingcontent-ms",
            "library-ms",
            "searchconnector-ms",
        ],
    ),
    (
        "a shortcut",
        &["lnk", "url", "webloc", "inetloc", "fileloc", "shortcut"],
    ),
    (
        "a disk image",
        &[
            "dmg",
            "iso",
            "img",
            "sparseimage",
            "sparsebundle",
            "vhd",
            "vhdx",
        ],
    ),
    (
        "an installer",
        &[
            "pkg",
            "mpkg",
            "msi",
            "msix",
            "appx",
            "deb",
            "rpm",
            "flatpakref",
            "snap",
            "prefpane",
            "kext",
            "msp",
            "mst",
            "msixbundle",
            "appxbundle",
            "appinstaller",
            "flatpak",
            "mobileconfig",
            "apk",
            "ipa",
            "xpi",
            "crx",
            "vsix",
            "safariextz",
        ],
    ),
    (
        "a library or loadable module",
        &[
            "dll",
            "ocx",
            "sys",
            "drv",
            "so",
            "dylib",
            "bundle",
            "plugin",
            "osax",
            "appex",
            "xpc",
            "framework",
            "qlgenerator",
            "mdimporter",
            "saver",
        ],
    ),
];

/// Apps whose role is running what they are given, by bundle id, desktop id or program file name
/// (lowercase). [`crate::apps::SHELLS`] are refused too.
const RUNNERS: &[&str] = &[
    "com.apple.terminal",
    "com.apple.scripteditor2",
    "com.apple.diskimagemounter",
    "com.apple.jarlauncher",
    "com.googlecode.iterm2",
    "dev.warp.warp-stable",
    "co.zeit.hyper",
    "org.tabby",
    "org.gnome.console",
    "org.gnome.ptyxis",
    "com.raggesilver.blackbox",
    "tilix",
    "com.gexperts.tilix",
    "terminator",
    "guake",
    "yakuake",
    "wine",
    "wt",
    "wt.exe",
    "windowsterminal.exe",
];

/// Words in an app's id or name that say it runs what it is given.
const RUNNER_WORDS: &[&str] = &[
    "terminal",
    "iterm",
    "scripteditor",
    "script editor",
    "automator",
    "shortcuts",
    "installer",
    "pythonlauncher",
    "python launcher",
    "powershell",
    "konsole",
    "xterm",
    "wezterm",
    "alacritty",
    "kitty",
    "ghostty",
];

/// `permission_denied` when `app` is a terminal, a shell or a script runner: a document opened
/// there would run, and it would run as the person.
pub fn check_opener(app: &Opener) -> Result<(), Error> {
    let id = app.bundle_id.trim().to_ascii_lowercase();
    let name = app.name.trim().to_ascii_lowercase();
    let runner = RUNNERS.contains(&id.as_str())
        || crate::apps::shell_program(&id).is_some()
        || crate::apps::shell_program(&name).is_some()
        || RUNNER_WORDS
            .iter()
            .any(|word| id.contains(word) || name.contains(word));
    if !runner {
        return Ok(());
    }
    Err(Error::new(
        ErrorCode::PermissionDenied,
        format!(
            "{} runs what it opens (a terminal or a script runner): a document is opened in an app \
             that shows it, never a program",
            app.name
        ),
    ))
}

/// The kind of program `file`'s extension names, if it names one.
pub fn program_kind(file: &Path) -> Option<&'static str> {
    let extension = file.extension()?.to_str()?.to_ascii_lowercase();
    PROGRAMS
        .iter()
        .find(|(_, extensions)| extensions.contains(&extension.as_str()))
        .map(|(kind, _)| *kind)
}

/// `Ok` when `file` is a document that may be opened: an absolute path to a regular file that is
/// not a link, has no execute bit and is not a program by its type. `invalid_params` for a
/// relative path, `not_found` when nothing is there, else `permission_denied` saying what it is.
pub fn check_document(file: &Path) -> Result<(), Error> {
    if !file.is_absolute() {
        return Err(invalid(format!(
            "{} is not an absolute path",
            file.display()
        )));
    }
    let shown = file.display();
    let refuse = |what: &str| {
        Err(Error::new(
            ErrorCode::PermissionDenied,
            format!("{shown} is {what}: a document is opened, never a program"),
        ))
    };
    let meta = match std::fs::symlink_metadata(file) {
        Ok(meta) => meta,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => {
            return Err(crate::not_found(format!("{shown} does not exist")));
        }
        Err(e) => return Err(Error::new(ErrorCode::IoError, format!("{shown}: {e}"))),
    };
    if meta.file_type().is_symlink() {
        return refuse("a link (open the file it points to)");
    }
    if meta.is_dir() {
        return refuse("a folder (an app is one)");
    }
    if !meta.is_file() {
        return refuse("not a regular file");
    }
    if let Some(kind) = program_kind(file) {
        return refuse(kind);
    }
    if executable(&meta) {
        return refuse("executable");
    }
    Ok(())
}

#[cfg(unix)]
fn executable(meta: &std::fs::Metadata) -> bool {
    use std::os::unix::fs::PermissionsExt;
    meta.permissions().mode() & 0o111 != 0
}

#[cfg(not(unix))]
fn executable(_: &std::fs::Metadata) -> bool {
    false
}

/// A document and the app it opens in, checked.
#[derive(Debug, Clone, PartialEq, Eq, Hash)]
pub struct Open {
    pub file: PathBuf,
    pub app: Opener,
}

impl fmt::Display for Open {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "open {} in {}", self.file.display(), self.app)
    }
}

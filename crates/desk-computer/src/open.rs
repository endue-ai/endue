//! Opening a document in an app (ADR 0477), never a program. ADR 0047 shows files and never opens
//! them, because a file's default app can be the system running it. Here a file is opened only
//! once it is plainly a document: a regular file, no link, no execute bit, and not of a kind the
//! system runs, opens as an app, mounts or installs. The check runs before anyone is asked and
//! again just before the system is.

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
        ],
    ),
];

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
        let name = self.file.file_name().map_or_else(
            || self.file.display().to_string(),
            |n| n.to_string_lossy().into_owned(),
        );
        write!(f, "open {name} in {}", self.app)
    }
}

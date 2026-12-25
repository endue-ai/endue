//! Running applications, and what `Control` may do to them: launch by bundle id or path, activate,
//! hide, quit. Quitting asks the app politely, as the Dock's Quit does; nothing here force-quits, so
//! an app with unsaved work keeps its chance to ask the person.
//!
//! An app computer use starts runs as the person, with all they may do (ADR 0694), so a launch
//! starts only an app the person installed: a bundle in the system's application folders on macOS,
//! a desktop entry from the system's or the person's application folders on Linux, and on Windows
//! no command shell or script host. The core also refuses a launch when the agent behind it may
//! write into the folders the app comes from.

use std::fmt;
use std::path::{Component, Path, PathBuf};

use crate::{Error, ErrorCode, invalid};

mod installed;

pub use installed::{Installed, named};

/// The system's application folders on macOS, where installed apps live. Safari and other apps of
/// the system's cryptex resolve to the last two. The person's own `~/Applications` is one too
/// ([`mac_app_folders`]); an agent that may write there is refused by the core instead.
pub const MAC_APP_FOLDERS: &[&str] = &[
    "/Applications",
    "/System/Applications",
    "/System/Library/CoreServices",
    "/System/Cryptexes/App/System/Applications",
    "/System/Volumes/Preboot/Cryptexes/App/System/Applications",
];

/// The roots under which Linux keeps its shared application folders; only the system writes them.
pub const LINUX_SYSTEM_ROOTS: &[&str] = &["/usr", "/var/lib/flatpak", "/var/lib/snapd"];

/// Program file names (lowercase, without `.exe`) that run commands or scripts they are given: a
/// launch on Windows never starts one, and no document opens in one.
pub const SHELLS: &[&str] = &[
    "cmd",
    "command",
    "powershell",
    "powershell_ise",
    "pwsh",
    "bash",
    "sh",
    "wsl",
    "wslhost",
    "conhost",
    "wscript",
    "cscript",
    "mshta",
    "rundll32",
    "regsvr32",
    "msiexec",
    "regedit",
    "forfiles",
    "python",
    "pythonw",
    "python3",
    "py",
    "pyw",
    "node",
    "perl",
    "ruby",
    "java",
    "javaw",
];

/// Whether `path` is absolute, has no `.` or `..` part, and lies strictly inside one of `folders`.
pub fn in_folders<P: AsRef<Path>>(path: &Path, folders: &[P]) -> bool {
    let plain = path.is_absolute()
        && path
            .components()
            .all(|c| matches!(c, Component::RootDir | Component::Normal(_)));
    plain
        && folders.iter().any(|folder| {
            path.strip_prefix(folder)
                .is_ok_and(|rest| rest.components().next().is_some())
        })
}

/// The application folders on macOS: [`MAC_APP_FOLDERS`] and, given the person's home folder,
/// their `~/Applications` (as written and with its links followed).
pub fn mac_app_folders(home: Option<&Path>) -> Vec<PathBuf> {
    let mut folders: Vec<PathBuf> = MAC_APP_FOLDERS.iter().map(PathBuf::from).collect();
    if let Some(home) = home.filter(|home| in_folders(home, &["/"])) {
        let own = home.join("Applications");
        if let Ok(real) = std::fs::canonicalize(&own)
            && real != own
        {
            folders.push(real);
        }
        folders.push(own);
    }
    folders
}

/// The person's home folder, as the desk process has it.
fn person_home() -> Option<PathBuf> {
    desk_env::HOME.get().filter(|home| home.is_absolute())
}

/// `permission_denied` unless the app bundle at `path` lies in the application folders of
/// [`mac_app_folders`] for `home`.
pub fn check_app_folder_in(path: &Path, home: Option<&Path>) -> Result<(), Error> {
    if in_folders(path, &mac_app_folders(home)) {
        return Ok(());
    }
    Err(Error::new(
        ErrorCode::PermissionDenied,
        format!(
            "{} is not in the application folders ({}, ~/Applications): computer use starts only \
             apps the person installed",
            path.display(),
            MAC_APP_FOLDERS[..3].join(", ")
        ),
    ))
}

/// [`check_app_folder_in`] for the person whose desk this is.
pub fn check_app_folder(path: &Path) -> Result<(), Error> {
    check_app_folder_in(path, person_home().as_deref())
}

/// Of the XDG data folders, those a Linux launch reads desktop entries from: the person's own
/// (`home`, `$XDG_DATA_HOME`) and the shared ones under [`LINUX_SYSTEM_ROOTS`]. A shared folder
/// elsewhere (one `$XDG_DATA_DIRS` adds in a folder the person, or an agent, may write) is left out.
pub fn linux_entry_dirs(home: Option<PathBuf>, shared: Vec<PathBuf>) -> Vec<PathBuf> {
    home.into_iter()
        .filter(|dir| in_folders(dir, &["/"]))
        .chain(
            shared
                .into_iter()
                .filter(|dir| in_folders(dir, LINUX_SYSTEM_ROOTS)),
        )
        .collect()
}

/// The XDG data folders a Linux launch reads, most important first: `$XDG_DATA_HOME` (else
/// `~/.local/share`), then those of `$XDG_DATA_DIRS` (else `/usr/local/share:/usr/share`) that
/// [`linux_entry_dirs`] keeps.
#[cfg(target_os = "linux")]
pub(crate) fn linux_data_dirs() -> Vec<PathBuf> {
    let home = desk_env::XDG_DATA_HOME
        .get()
        .filter(|p| p.is_absolute())
        .or_else(|| desk_env::HOME.get().map(|home| home.join(".local/share")));
    let shared = desk_env::named("XDG_DATA_DIRS")
        .and_then(|value| value.into_string().ok())
        .filter(|value| !value.trim().is_empty())
        .unwrap_or_else(|| "/usr/local/share:/usr/share".to_owned());
    linux_entry_dirs(home, shared.split(':').map(PathBuf::from).collect())
}

/// The shell or script host a Windows program file name (`cmd`, `PowerShell.exe`) names, if any.
pub fn shell_program(file: &str) -> Option<&'static str> {
    let lower = file.trim().to_ascii_lowercase();
    let stem = lower.strip_suffix(".exe").unwrap_or(&lower);
    SHELLS.iter().find(|shell| **shell == stem).copied()
}

/// The folders the apps a launch starts come from on this system, for the person whose home is
/// `home`: on macOS the application folders, `~/Applications` among them; on Linux their desktop
/// entries' `applications` folders; on Windows none (a launch names a program, which the shell
/// finds).
pub fn launch_folders(home: &Path) -> Vec<PathBuf> {
    #[cfg(target_os = "linux")]
    {
        let mut folders: Vec<PathBuf> = linux_data_dirs()
            .into_iter()
            .map(|dir| dir.join("applications"))
            .collect();
        let own = home.join(".local/share/applications");
        if !folders.contains(&own) {
            folders.push(own);
        }
        folders
    }
    #[cfg(not(target_os = "linux"))]
    {
        if cfg!(target_os = "macos") {
            mac_app_folders(Some(home))
        } else {
            Vec::new()
        }
    }
}

/// One running application.
#[derive(Debug, Clone, PartialEq, Eq, Hash)]
pub struct App {
    pub pid: i32,
    pub name: String,
    pub bundle_id: Option<String>,
    /// The bundle's path, when it has one.
    pub path: Option<String>,
    /// The app in front, which receives keyboard input: never one that shows the person nothing (ADR 1010).
    pub active: bool,
    pub hidden: bool,
    /// An ordinary app with a Dock icon and menu bar; agents and helpers are not.
    pub regular: bool,
}

/// Which application to launch.
#[derive(Debug, Clone, PartialEq, Eq, Hash)]
pub enum Launch {
    /// A bundle identifier such as `com.apple.TextEdit`.
    BundleId(String),
    /// An absolute path to an `.app` bundle.
    Path(String),
}

impl Launch {
    /// `invalid_params` unless a bundle id is 1–255 letters, digits, `.` and `-`, or a path is
    /// absolute, names an `.app` bundle and holds no control characters; `permission_denied` for a
    /// bundle outside the system's application folders.
    pub fn check(&self) -> Result<(), Error> {
        match self {
            Launch::BundleId(id) => {
                let ok = !id.is_empty()
                    && id.len() <= 255
                    && id
                        .chars()
                        .all(|c| c.is_ascii_alphanumeric() || c == '.' || c == '-');
                if !ok {
                    return Err(invalid(format!("{id:?} is not a bundle identifier")));
                }
            }
            Launch::Path(path) => {
                let trimmed = path.trim_end_matches('/');
                let ok = path.starts_with('/')
                    && !path.chars().any(char::is_control)
                    && trimmed.to_ascii_lowercase().ends_with(".app");
                if !ok {
                    return Err(invalid(format!(
                        "{path:?} is not an absolute path to an .app bundle"
                    )));
                }
                check_app_folder(Path::new(trimmed))?;
            }
        }
        Ok(())
    }
}

impl fmt::Display for Launch {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Launch::BundleId(id) => f.write_str(id),
            Launch::Path(path) => f.write_str(path),
        }
    }
}

/// What `Control` may do to a running app.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum AppOp {
    /// Unhide it and bring it to the front with its windows.
    Activate,
    Hide,
    /// Ask it to quit, as the Dock's Quit does; it may ask to save first, or refuse.
    Quit,
    /// End it at once, as Force Quit does (ADR 0931): what it has not saved is lost. macOS only.
    ForceQuit,
}

impl AppOp {
    pub fn verb(self) -> &'static str {
        match self {
            AppOp::Activate => "activate",
            AppOp::Hide => "hide",
            AppOp::Quit => "quit",
            AppOp::ForceQuit => "force quit",
        }
    }

    /// What a computer that ends no app at once answers to `ForceQuit`.
    #[cfg(not(target_os = "macos"))]
    pub(crate) fn unforced<T>() -> Result<T, crate::Error> {
        let why = "force quitting an app is served on macOS only";
        Err(crate::Error::new(crate::ErrorCode::Unsupported, why))
    }
}

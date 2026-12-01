//! Where the shell finds its files and keeps its data.

use std::path::{Path, PathBuf};

/// The app identifier: the data folder's name, the Tauri desk's too, so an updated desk keeps
/// its data.
pub const IDENTIFIER: &str = "ai.endue.desktop";

/// The page the main window opens unless `DESK_SHELL_URL` names another.
pub const START_URL: &str = "desk-app://app/index.html";

/// The built web runtime the `desk-app` scheme serves: `DESK_SHELL_DIST` in a development build,
/// else the bundle's copy (`Contents/Resources/shell` on macOS, `shell/` beside the binary
/// elsewhere), else the repository's `desktop/desk/dist` for development builds. A release build
/// serves only its own copy: the runtime's files hold every grant the desk gives itself. The
/// built-in apps sit beside it (`app_dirs`). An error says what is missing and what the person can
/// do: without these files there is no desk.
pub fn dist() -> Result<PathBuf, String> {
    if let Some(dir) = std::env::var_os("DESK_SHELL_DIST").filter(|_| cfg!(debug_assertions)) {
        return Ok(PathBuf::from(dir));
    }
    let exe = std::env::current_exe().unwrap_or_default();
    let development = option_env!("DESK_PACKAGED_SHELL")
        .is_none()
        .then(|| Path::new(env!("CARGO_MANIFEST_DIR")));
    dist_from(&exe, development)
}

/// Packaged programs resolve the installed shell even when an installation is incomplete.
/// Only an unpackaged development binary can fall back to the build checkout.
fn dist_from(exe: &Path, development: Option<&Path>) -> Result<PathBuf, String> {
    if let Some(root) = development {
        return Ok(bundled(exe).unwrap_or_else(|| root.join("../dist")));
    }
    resource(exe, "shell").ok_or_else(|| {
        format!(
            "endue cannot find its own files: the system did not say which folder its program is \
             in (\"{}\"). Install endue again.",
            exe.display()
        )
    })
}

/// The shell's files inside a bundle around `exe`, when they are there.
fn bundled(exe: &Path) -> Option<PathBuf> {
    let candidate = resource(exe, "shell")?;
    candidate.join("index.html").is_file().then_some(candidate)
}

/// `name` among a package's resources around `exe`: `Contents/Resources/<name>` on macOS, beside
/// the executable elsewhere (the install folder on Windows, `/usr/lib/endue-desk` on Linux).
pub(crate) fn resource(exe: &Path, name: &str) -> Option<PathBuf> {
    let dir = exe.parent()?;
    Some(if cfg!(target_os = "macos") {
        dir.parent()?.join("Resources").join(name)
    } else {
        dir.join(name)
    })
}

/// The folders whose apps install as built in: `DESK_APP_DIRS` when it is set (`just dev` and
/// the e2e point it at the repository's `apps/`), else the package's own copy of `apps/`
/// (#47; in the development bundle a link to the repository's), else none.
pub fn app_dirs() -> Vec<PathBuf> {
    if desk_boot::boot::dev_var("DESK_APP_DIRS").is_some() {
        return desk_boot::boot::env_paths("DESK_APP_DIRS");
    }
    bundled_apps(&std::env::current_exe().unwrap_or_default())
        .into_iter()
        .collect()
}

/// The built-in apps a package around `exe` carries, when it carries them.
fn bundled_apps(exe: &Path) -> Option<PathBuf> {
    resource(exe, "apps").filter(|dir| dir.is_dir())
}

/// The URL the main window opens: `DESK_SHELL_URL` in a development build, else the desk's own.
pub fn start_url() -> String {
    std::env::var("DESK_SHELL_URL")
        .ok()
        .filter(|_| cfg!(debug_assertions))
        .unwrap_or_else(|| START_URL.to_owned())
}

/// The per-user data folder, as Tauri's `app_data_dir`: Application Support on macOS, the roaming
/// AppData on Windows, `$XDG_DATA_HOME` (else `~/.local/share`) on Linux.
pub fn data_dir() -> PathBuf {
    let home = home_dir();
    let base = if cfg!(target_os = "macos") {
        home.join("Library").join("Application Support")
    } else if cfg!(target_os = "windows") {
        std::env::var_os("APPDATA")
            .map(PathBuf::from)
            .unwrap_or_else(|| home.join("AppData").join("Roaming"))
    } else {
        std::env::var_os("XDG_DATA_HOME")
            .map(PathBuf::from)
            .unwrap_or_else(|| home.join(".local").join("share"))
    };
    base.join(IDENTIFIER)
}

/// CEF's cache and profile root, inside the data folder.
pub fn cef_root() -> PathBuf {
    data_dir().join("cef")
}

/// The person's home folder.
pub fn home_dir() -> PathBuf {
    std::env::var_os("HOME")
        .or_else(|| std::env::var_os("USERPROFILE"))
        .map(PathBuf::from)
        .unwrap_or_else(std::env::temp_dir)
}

#[cfg(test)]
mod tests {
    use super::{IDENTIFIER, bundled, bundled_apps, data_dir, dist_from};
    use std::fs;
    use std::path::Path;

    #[test]
    fn a_package_carries_its_built_in_apps_beside_the_shell() {
        let dir = std::env::temp_dir().join(format!("desk-shell-apps-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        let (exe, apps) = if cfg!(target_os = "macos") {
            let contents = dir.join("Desk.app/Contents");
            (
                contents.join("MacOS/endue-desk"),
                contents.join("Resources/apps"),
            )
        } else {
            (dir.join("endue-desk"), dir.join("apps"))
        };
        fs::create_dir_all(exe.parent().unwrap()).unwrap();
        assert_eq!(bundled_apps(&exe), None, "a development build carries none");
        fs::create_dir_all(apps.join("dock")).unwrap();
        assert_eq!(bundled_apps(&exe), Some(apps));
        let _ = fs::remove_dir_all(dir);
    }

    /// The development bundle links the repository's `apps/` (`desk-shell-bundle`), so the app
    /// opened without `DESK_APP_DIRS` is not a desk without apps.
    #[cfg(target_os = "macos")]
    #[test]
    fn a_development_bundle_finds_the_apps_it_links_to() {
        let dir = std::env::temp_dir().join(format!("desk-shell-linked-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        let contents = dir.join("Desk.app/Contents");
        let exe = contents.join("MacOS/endue-desk");
        let linked = contents.join("Resources/apps");
        fs::create_dir_all(exe.parent().unwrap()).unwrap();
        fs::create_dir_all(linked.parent().unwrap()).unwrap();
        fs::create_dir_all(dir.join("repository/apps/launcher")).unwrap();
        std::os::unix::fs::symlink(dir.join("repository/apps"), &linked).unwrap();
        let found = bundled_apps(&exe).expect("the linked folder");
        assert!(found.join("launcher").is_dir());
        fs::remove_dir_all(dir.join("repository")).unwrap();
        assert_eq!(bundled_apps(&exe), None, "a link to nothing is no folder");
        let _ = fs::remove_dir_all(dir);
    }

    #[test]
    fn the_data_folder_is_named_after_the_identifier() {
        assert!(data_dir().ends_with(IDENTIFIER));
    }

    #[test]
    fn a_bundle_is_used_only_when_it_holds_the_shell() {
        let dir = tempfile_dir();
        let exe = if cfg!(target_os = "macos") {
            dir.join("Desk.app/Contents/MacOS/endue-desk")
        } else {
            dir.join("endue-desk")
        };
        fs::create_dir_all(exe.parent().unwrap()).unwrap();
        assert_eq!(bundled(&exe), None);
        let shell = if cfg!(target_os = "macos") {
            dir.join("Desk.app/Contents/Resources/shell")
        } else {
            dir.join("shell")
        };
        let development = dir.join("checkout/desktop/desk/shell");
        assert_eq!(
            dist_from(&exe, Some(&development)),
            Ok(development.join("../dist"))
        );
        assert_eq!(dist_from(&exe, None), Ok(shell.clone()));
        fs::create_dir_all(&shell).unwrap();
        fs::write(shell.join("index.html"), "<!doctype html>").unwrap();
        assert_eq!(bundled(&exe), Some(shell));
        let _ = fs::remove_dir_all(dir);
    }

    /// The OS did not say where the program is: a packaged desk has no files to look for beside it.
    #[test]
    fn a_packaged_desk_that_cannot_find_its_files_says_so() {
        for exe in ["", "/"] {
            let why = dist_from(Path::new(exe), None).unwrap_err();
            assert!(why.contains("its own files"), "{why}");
            assert!(why.contains("Install endue again"), "{why}");
        }
        let development = Path::new("checkout/desktop/desk/shell");
        assert_eq!(
            dist_from(Path::new(""), Some(development)),
            Ok(development.join("../dist")),
            "a development build still has its checkout"
        );
    }

    fn tempfile_dir() -> std::path::PathBuf {
        let dir = std::env::temp_dir().join(format!("desk-shell-paths-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        dir
    }
}

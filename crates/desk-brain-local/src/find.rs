//! Where a brain's program is: the first of its names on the PATH, else in the folders installers
//! use under the home folder and the system's, as an app started from the Finder does not have the
//! terminal's PATH, and last inside the apps that carry one, so a program the person installed is
//! always chosen first. OpenAI's desktop app carries the Codex CLI.

use std::ffi::OsString;
use std::path::{Path, PathBuf};

/// The apps that carry the Codex CLI: OpenAI's desktop app, named `Codex` in its first builds and
/// `ChatGPT` since (bundle id `com.openai.codex`).
const CODEX_APPS: [&str; 2] = ["Codex.app", "ChatGPT.app"];
/// Where such an app keeps the CLI, as its `codex-package.json` (`layoutVersion` 1) says.
const CODEX_IN_APP: &str = "Contents/Resources/codex-cli/bin";

/// The first of `names` in the folders looked in, in their order.
pub(crate) fn find_program(
    names: &[&str],
    path: Option<OsString>,
    home: Option<PathBuf>,
) -> Option<PathBuf> {
    first(names, &folders(path, home.as_deref()))
}

fn first(names: &[&str], folders: &[PathBuf]) -> Option<PathBuf> {
    folders
        .iter()
        .flat_map(|folder| names.iter().map(move |name| folder.join(name)))
        .find(|candidate| candidate.is_file())
}

/// The PATH, the install folders under `home`, the system's, then the folders inside apps.
fn folders(path: Option<OsString>, home: Option<&Path>) -> Vec<PathBuf> {
    let mut folders: Vec<PathBuf> = path.iter().flat_map(std::env::split_paths).collect();
    if let Some(home) = home {
        for under in [
            ".local/bin",
            ".claude/local",
            ".npm-global/bin",
            ".bun/bin",
            ".volta/bin",
        ] {
            folders.push(home.join(under));
        }
    }
    folders.extend(["/opt/homebrew/bin", "/usr/local/bin"].map(PathBuf::from));
    folders.extend(app_folders(home));
    folders
}

/// The folders inside apps that carry a program, on macOS: the person's own Applications folder
/// first, then the system's. Elsewhere none.
fn app_folders(home: Option<&Path>) -> Vec<PathBuf> {
    if !cfg!(target_os = "macos") {
        return Vec::new();
    }
    let mut roots: Vec<PathBuf> = home
        .map(|home| home.join("Applications"))
        .into_iter()
        .collect();
    roots.push(PathBuf::from("/Applications"));
    roots
        .iter()
        .flat_map(|apps| CODEX_APPS.map(|app| apps.join(app).join(CODEX_IN_APP)))
        .collect()
}

#[cfg(test)]
#[path = "find_tests.rs"]
mod tests;

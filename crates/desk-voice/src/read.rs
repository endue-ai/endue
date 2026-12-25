//! What the crates that run a model read (desk-speaker, desk-turn): the desk's data folder, and
//! the model the person said yes to under a model's folder there. Only this crate writes them.

use std::fs;
use std::path::{Path, PathBuf};

/// The speaker model's folder in the desk's data folder, where desk-speaker reads it (ADR 0613).
pub const SPEAKER_FOLDER: &str = "eris-speaker";

/// The per-user data folder the desk keeps its files in, as the shell names it.
pub fn data_dir() -> PathBuf {
    let home = || {
        desk_env::HOME
            .get()
            .or_else(|| desk_env::USERPROFILE.get())
            .unwrap_or_else(std::env::temp_dir)
    };
    let base = if cfg!(target_os = "macos") {
        home().join("Library").join("Application Support")
    } else if cfg!(windows) {
        desk_env::APPDATA
            .get()
            .unwrap_or_else(|| home().join("AppData").join("Roaming"))
    } else {
        desk_env::XDG_DATA_HOME
            .get()
            .unwrap_or_else(|| home().join(".local").join("share"))
    };
    base.join("ai.endue.desktop")
}

/// The approved model under `root`: a yes in `choice.json` to a version whose folder holds a
/// verified manifest and its first file, whole.
pub fn approved(root: &Path) -> Option<(String, PathBuf)> {
    let read = |path: PathBuf| -> Option<serde_json::Value> {
        serde_json::from_slice(&fs::read(path).ok()?).ok()
    };
    let choice = read(root.join("choice.json"))?;
    let version = choice["version"].as_str()?;
    let hex = version.len() == 40 && version.bytes().all(|b| b.is_ascii_hexdigit());
    if !hex || choice["local"].as_bool() != Some(true) {
        return None;
    }
    let dir = root.join(version);
    let verified = read(dir.join("verified.json"))?;
    if verified["revision"].as_str() != Some(version) {
        return None;
    }
    let file = verified["files"].get(0)?;
    let name = file["name"].as_str()?;
    if name.contains(['/', '\\']) || name.starts_with('.') {
        return None;
    }
    let path = dir.join(name);
    let whole =
        fs::metadata(&path).is_ok_and(|m| m.is_file() && Some(m.len()) == file["size"].as_u64());
    whole.then(|| (version.to_owned(), path))
}

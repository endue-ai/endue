//! The model on this computer. desk-voice downloads it, only after a yes in Settings (ADR 0457),
//! into the desk's data folder; here it is only read, at the point of use, as the desk reads its
//! hearing model (`desk_sys::speech::local`): `choice.json` names the version the person said yes
//! to, and `<version>/verified.json` lists the file that came whole and passed its checksum.
//! Without both there is no model. It loads once per version and stays loaded.

use std::fs;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, PoisonError};

use crate::{Error, FOLDER, Speaker};

/// The model the person said yes to, loaded on first use.
pub struct Installed {
    root: PathBuf,
    loaded: Mutex<Option<(String, Arc<Speaker>)>>,
}

impl Installed {
    /// The model under `root`, as desk-voice keeps it.
    pub fn new(root: impl Into<PathBuf>) -> Self {
        Self {
            root: root.into(),
            loaded: Mutex::new(None),
        }
    }

    /// The model in the desk's data folder.
    pub fn here() -> Self {
        Self::new(data_dir().join(FOLDER))
    }

    /// The version of the model on this computer, if one is.
    pub fn version(&self) -> Option<String> {
        approved(&self.root).map(|(version, _)| version)
    }

    /// The model and its version: `NoModel` while none is here, loaded once per version.
    pub fn speaker(&self) -> Result<(String, Arc<Speaker>), Error> {
        let (version, path) = approved(&self.root).ok_or(Error::NoModel)?;
        let mut loaded = self.loaded.lock().unwrap_or_else(PoisonError::into_inner);
        if let Some((held, speaker)) = loaded.as_ref()
            && *held == version
        {
            return Ok((version, Arc::clone(speaker)));
        }
        let speaker = Arc::new(Speaker::open(&path)?);
        *loaded = Some((version.clone(), Arc::clone(&speaker)));
        Ok((version, speaker))
    }
}

/// The per-user data folder the desk keeps its files in, as the shell names it.
fn data_dir() -> PathBuf {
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_a_yes_to_a_verified_whole_file_is_a_model() {
        let root =
            std::env::temp_dir().join(format!("desk-speaker-approved-{}", std::process::id()));
        let _ = fs::remove_dir_all(&root);
        let version = "a".repeat(40);
        let dir = root.join(&version);
        fs::create_dir_all(&dir).unwrap();
        assert_eq!(approved(&root), None);
        fs::write(dir.join("m.onnx"), b"12345").unwrap();
        let verified =
            serde_json::json!({"revision": version, "files": [{"name": "m.onnx", "size": 5}]});
        fs::write(dir.join("verified.json"), verified.to_string()).unwrap();
        let choice =
            |local: bool| serde_json::json!({"version": version, "local": local}).to_string();
        fs::write(root.join("choice.json"), choice(false)).unwrap();
        assert_eq!(approved(&root), None, "a no is no model");
        fs::write(root.join("choice.json"), choice(true)).unwrap();
        assert_eq!(approved(&root), Some((version.clone(), dir.join("m.onnx"))));
        fs::write(dir.join("m.onnx"), b"1234").unwrap();
        assert_eq!(approved(&root), None, "a file cut short is no model");
        assert!(matches!(
            Installed::new(&root).speaker(),
            Err(Error::NoModel)
        ));
        let _ = fs::remove_dir_all(&root);
    }
}

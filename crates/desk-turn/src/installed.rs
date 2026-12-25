//! The model on this computer. desk-voice downloads it, on its own unless the person turned it off
//! (ADR 0882), and checks it against its pinned SHA-256; here it is read where it is used, and
//! checked again before it loads: a file that is not the pinned release is no model. It loads once
//! per version and stays loaded.

use std::fs;
use std::path::PathBuf;
use std::sync::{Arc, Mutex, PoisonError};

use sha2::{Digest, Sha256};

use crate::{Error, FOLDER, Turn};

/// The model in use (taken on its own or turned on), loaded on first use.
pub struct Installed {
    root: PathBuf,
    loaded: Mutex<Option<(String, Arc<Turn>)>>,
}

/// The pinned release's commit and its file's SHA-256, as desk-voice ships them.
pub fn pinned() -> Option<(String, String)> {
    let release: serde_json::Value = serde_json::from_str(desk_voice::TURN_RELEASE).ok()?;
    let revision = release["revision"].as_str()?.to_owned();
    let hash = release["files"].get(0)?["hash"]
        .as_str()?
        .to_ascii_lowercase();
    Some((revision, hash))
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
        Self::new(desk_voice::data_dir().join(FOLDER))
    }

    /// The model and its version: `NoModel` while none is here, `NotPinned` for a file that is not
    /// the pinned release, loaded once per version.
    pub fn turn(&self) -> Result<(String, Arc<Turn>), Error> {
        let (version, path) = desk_voice::approved(&self.root).ok_or(Error::NoModel)?;
        let mut loaded = self.loaded.lock().unwrap_or_else(PoisonError::into_inner);
        if let Some((held, turn)) = loaded.as_ref()
            && *held == version
        {
            return Ok((version, Arc::clone(turn)));
        }
        let (revision, hash) = pinned().ok_or(Error::NotPinned)?;
        let bytes = fs::read(&path).map_err(|e| Error::Model(e.to_string()))?;
        if version != revision || hex::encode(Sha256::digest(&bytes)) != hash {
            return Err(Error::NotPinned);
        }
        let turn = Arc::new(Turn::open(&path)?);
        *loaded = Some((version.clone(), Arc::clone(&turn)));
        Ok((version, turn))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_file_that_is_not_the_pinned_release_is_no_model() {
        let root = std::env::temp_dir().join(format!("desk-turn-pinned-{}", std::process::id()));
        let _ = fs::remove_dir_all(&root);
        let installed = Installed::new(&root);
        assert_eq!(installed.turn().err(), Some(Error::NoModel));
        let (revision, hash) = pinned().unwrap();
        assert_eq!((revision.len(), hash.len()), (40, 64));
        let dir = root.join(&revision);
        fs::create_dir_all(&dir).unwrap();
        // A whole file desk-voice took, but not the pinned one: the hash says so.
        fs::write(dir.join("m.onnx"), b"12345").unwrap();
        let verified =
            serde_json::json!({"revision": revision, "files": [{"name": "m.onnx", "size": 5}]});
        fs::write(dir.join("verified.json"), verified.to_string()).unwrap();
        let yes = serde_json::json!({"version": revision, "local": true});
        fs::write(root.join("choice.json"), yes.to_string()).unwrap();
        assert_eq!(installed.turn().err(), Some(Error::NotPinned));
        let _ = fs::remove_dir_all(&root);
    }
}

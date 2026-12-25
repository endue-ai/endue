//! The model on this computer. desk-voice downloads it, only after a yes in Settings (ADR 0457),
//! into the desk's data folder; here it is only read, at the point of use, as the desk reads its
//! hearing model (`desk_sys::speech::local`): `choice.json` names the version the person said yes
//! to, and `<version>/verified.json` lists the file that came whole and passed its checksum.
//! Without both there is no model. It loads once per version and stays loaded.

use std::path::PathBuf;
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
        Self::new(desk_voice::data_dir().join(FOLDER))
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

pub use desk_voice::approved;

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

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

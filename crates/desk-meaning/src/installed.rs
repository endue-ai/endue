//! The model on this computer. desk-voice downloads it and checks it against its pinned SHA-256;
//! here it is checked again before it is brought into memory: a file that is not the pinned release
//! is no model. `load` does that, away from any turn, once per version. `version` and `vector` never
//! wait for it: until the model is in memory there is none, and memory is searched by words.

use std::fs::File;
use std::io::Read;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, PoisonError, RwLock};

use desk_memory::Meaning;
use sha2::{Digest, Sha256};

use crate::{FOLDER, Reader};

/// The model the person's desk took or turned on, once it is in memory.
pub struct Installed {
    root: PathBuf,
    /// The release the desk reads: its commit and its file's SHA-256.
    pinned: Option<(String, String)>,
    held: RwLock<Option<(String, Arc<Reader>)>>,
    /// One load at a time; a file that would not load is not tried again in this run.
    loading: Mutex<Option<String>>,
}

/// The pinned release's commit and its file's SHA-256, as desk-voice ships them.
pub fn pinned() -> Option<(String, String)> {
    let release: serde_json::Value = serde_json::from_str(desk_voice::MEANING_RELEASE).ok()?;
    let revision = release["revision"].as_str()?.to_owned();
    let hash = release["files"].get(0)?["hash"].as_str()?;
    Some((revision, hash.to_ascii_lowercase()))
}

impl Installed {
    /// The model under `root`, as desk-voice keeps it.
    pub fn new(root: impl Into<PathBuf>) -> Self {
        Self::of(root.into(), pinned())
    }

    /// The model in the desk's data folder.
    pub fn here() -> Self {
        Self::new(desk_voice::data_dir().join(FOLDER))
    }

    fn of(root: PathBuf, pinned: Option<(String, String)>) -> Self {
        Self {
            root,
            pinned,
            held: RwLock::new(None),
            loading: Mutex::new(None),
        }
    }

    /// The model in memory and its version; none once it was turned off or removed.
    fn held(&self) -> Option<(String, Arc<Reader>)> {
        let held = self.held.read().unwrap_or_else(PoisonError::into_inner);
        let (version, reader) = held.as_ref()?;
        Some((version.clone(), Arc::clone(reader)))
    }

    /// The pinned model at `path`, or why it is none.
    fn open(&self, version: &str, path: &Path) -> Result<Reader, String> {
        let (revision, hash) = self.pinned.as_ref().ok_or("no release is pinned")?;
        if version != revision || sha256(path)? != *hash {
            return Err("it is not the release the desk knows".to_owned());
        }
        Reader::open(path)
    }
}

impl Meaning for Installed {
    fn load(&self) -> bool {
        let mut refused = self.loading.lock().unwrap_or_else(PoisonError::into_inner);
        let approved = desk_voice::approved(&self.root);
        let held = self.held().map(|(version, _)| version);
        let Some((version, path)) = approved else {
            // Turned off or removed: its memory is given back.
            *self.held.write().unwrap_or_else(PoisonError::into_inner) = None;
            *refused = None;
            return false;
        };
        if held.as_ref() == Some(&version) {
            return true;
        }
        if refused.as_ref() == Some(&version) {
            return false;
        }
        match self.open(&version, &path) {
            Ok(reader) => {
                let held = Some((version, Arc::new(reader)));
                *self.held.write().unwrap_or_else(PoisonError::into_inner) = held;
                true
            }
            Err(why) => {
                eprintln!("endue: memory is searched by words, the model did not load: {why}");
                *refused = Some(version);
                false
            }
        }
    }

    fn version(&self) -> Option<String> {
        let (version, _) = self.held()?;
        // The person's no holds from the next line on, before the memory is given back.
        let approved = desk_voice::approved(&self.root).is_some_and(|(now, _)| now == version);
        approved.then_some(version)
    }

    fn vector(&self, text: &str) -> Result<Vec<f32>, String> {
        let (_, reader) = self.held().ok_or("the model is not in memory")?;
        reader.vector(text)
    }
}

fn sha256(path: &Path) -> Result<String, String> {
    let mut file = File::open(path).map_err(|e| e.to_string())?;
    let mut digest = Sha256::new();
    let mut part = vec![0; 1 << 20];
    loop {
        match file.read(&mut part).map_err(|e| e.to_string())? {
            0 => return Ok(hex::encode(digest.finalize())),
            read => digest.update(&part[..read]),
        }
    }
}

#[cfg(test)]
#[path = "../tests/made/mod.rs"]
#[expect(
    dead_code,
    reason = "shared with tests/reads.rs, which uses more of it"
)]
mod made;

#[cfg(test)]
mod tests {
    use std::fs;

    use super::made::{Made, Piece};
    use super::*;

    const REVISION: &str = "0123456789abcdef0123456789abcdef01234567";
    const NAME: &str = "small.gguf";

    /// A model's folder as desk-voice leaves it, with the small made-up model in it.
    struct Kept {
        root: PathBuf,
        hash: String,
    }

    impl Kept {
        fn new(tag: &str) -> Self {
            let name = format!("desk-meaning-{tag}-{}", std::process::id());
            let root = std::env::temp_dir().join(name);
            let _ = fs::remove_dir_all(&root);
            let dir = root.join(REVISION);
            fs::create_dir_all(&dir).unwrap();
            let pieces: Vec<Piece<'_>> = ["<pad>", "<eos>", "<bos>", "<unk>", "a", "b"]
                .map(|piece| (piece, -1.0, 1))
                .to_vec();
            let model = Made::whole(&pieces, false);
            fs::write(dir.join(NAME), &model).unwrap();
            let files = serde_json::json!([{"name": NAME, "size": model.len()}]);
            let verified = serde_json::json!({"revision": REVISION, "files": files});
            fs::write(dir.join("verified.json"), verified.to_string()).unwrap();
            let hash = hex::encode(Sha256::digest(&model));
            let kept = Self { root, hash };
            kept.say(true);
            kept
        }

        fn say(&self, yes: bool) {
            let choice = serde_json::json!({"version": REVISION, "local": yes});
            fs::write(self.root.join("choice.json"), choice.to_string()).unwrap();
        }

        fn installed(&self, revision: &str, hash: &str) -> Installed {
            Installed::of(self.root.clone(), Some((revision.into(), hash.into())))
        }
    }

    impl Drop for Kept {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.root);
        }
    }

    #[test]
    fn it_reads_once_it_is_in_memory_and_until_the_person_turns_it_off() {
        let kept = Kept::new("on-off");
        let model = kept.installed(REVISION, &kept.hash);
        assert_eq!(
            model.version(),
            None,
            "not in memory yet, and it says so at once"
        );
        assert!(model.vector("ab").is_err());
        assert!(model.load());
        assert!(model.load(), "it stays");
        assert_eq!(model.version().as_deref(), Some(REVISION));
        assert_eq!(model.vector("ab").unwrap().len(), made::WIDTH);
        // Turned off in Settings: none from the next line on, though its memory is not back yet.
        kept.say(false);
        assert_eq!(model.version(), None);
        assert!(!model.load());
        assert!(model.vector("ab").is_err(), "its memory is given back");
        kept.say(true);
        assert!(model.load());
        assert_eq!(model.version().as_deref(), Some(REVISION));
        // Removed while in use.
        fs::remove_dir_all(kept.root.join(REVISION)).unwrap();
        assert_eq!(model.version(), None);
        assert!(!model.load());
    }

    #[test]
    fn a_file_that_is_not_the_pinned_release_is_no_model() {
        let (revision, hash) = pinned().unwrap();
        assert_eq!((revision.len(), hash.len()), (40, 64));
        let kept = Kept::new("pinned");
        let others = [
            kept.installed(REVISION, &"0".repeat(64)),
            kept.installed(&revision, &kept.hash),
            Installed::of(kept.root.clone(), None),
            Installed::new(kept.root.join("nothing-here")),
        ];
        for other in others {
            assert!(!other.load());
            assert!(!other.load(), "nor the next time");
            assert_eq!(other.version(), None);
        }
        // The right hash of a file that is no model.
        let path = kept.root.join(REVISION).join(NAME);
        let size = fs::metadata(&path).unwrap().len();
        let broken = vec![7; usize::try_from(size).unwrap()];
        fs::write(&path, &broken).unwrap();
        let model = kept.installed(REVISION, &hex::encode(Sha256::digest(&broken)));
        assert!(!model.load());
        assert_eq!(model.version(), None);
    }
}

//! Only fixed data files from the official CustomVoice repository reach the cache. The full Hub
//! commit makes URLs immutable. Unchanged inference files keep the current consent version.
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::{
    fs,
    io::{self, Read},
    path::{Path, PathBuf},
    process::Command,
};

const VERIFIED: &str = "verified.json";
const REPO: &str = "https://huggingface.co/Qwen/Qwen3-TTS-12Hz-0.6B-CustomVoice";
const INFO: &str =
    "https://huggingface.co/api/models/Qwen/Qwen3-TTS-12Hz-0.6B-CustomVoice?blobs=true";

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub(crate) struct Release {
    pub revision: String,
    pub files: Vec<Asset>,
}
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub(crate) struct Asset {
    pub name: String,
    pub size: u64,
    pub hash: String,
}

fn hex(text: &str, n: usize) -> bool {
    text.len() == n && text.bytes().all(|b| b.is_ascii_hexdigit())
}

impl Release {
    #[expect(clippy::expect_used, reason = "the manifest comes with the build")]
    pub fn initial() -> Self {
        serde_json::from_str(include_str!("model.json")).expect("bundled Qwen model manifest")
    }

    pub fn validate(&self) -> bool {
        let known = Self::initial();
        hex(&self.revision, 40)
            && self.files.len() == known.files.len()
            && self.files.iter().zip(known.files).all(|(f, k)| {
                f.name == k.name && f.size > 0 && f.size <= k.size * 2 && hex(&f.hash, k.hash.len())
            })
    }

    pub fn directory(&self, root: &Path) -> PathBuf {
        root.join(&self.revision)
    }

    pub fn ready(&self, root: &Path) -> bool {
        let dir = self.directory(root);
        Self::installed_manifest(&dir).as_ref() == Some(self)
            && self.files.iter().all(|f| {
                fs::metadata(dir.join(&f.name)).is_ok_and(|m| m.is_file() && m.len() == f.size)
            })
    }

    fn installed_manifest(dir: &Path) -> Option<Self> {
        serde_json::from_slice(&fs::read(dir.join(VERIFIED)).ok()?).ok()
    }

    /// Under the installer lock, retire only files our installer owns in older verified releases.
    fn prune_older(&self, root: &Path) {
        let Ok(entries) = fs::read_dir(root) else {
            return;
        };
        for entry in entries.flatten() {
            let dir = entry.path();
            let name = entry.file_name();
            let Some(revision) = name.to_str() else {
                continue;
            };
            if revision == self.revision
                || !hex(revision, 40)
                || !entry.file_type().is_ok_and(|f| f.is_dir())
            {
                continue;
            }
            let Some(old) = Self::installed_manifest(&dir) else {
                continue;
            };
            if old.revision != revision || !old.validate() {
                continue;
            }
            for asset in old.files {
                let _ = fs::remove_file(dir.join(asset.name));
            }
            let _ = fs::remove_dir(dir.join("speech_tokenizer"));
            let _ = fs::remove_file(dir.join(VERIFIED));
            let _ = fs::remove_dir(dir);
        }
    }

    pub fn latest() -> io::Result<Self> {
        let out = curl()
            .args(["--max-time", "15", "--max-filesize", "1048576", INFO])
            .output()?;
        if !out.status.success() {
            return Err(io::Error::other("could not check the voice model"));
        }
        Self::from_hub(&serde_json::from_slice(&out.stdout)?)
    }

    fn from_hub(hub: &serde_json::Value) -> io::Result<Self> {
        let invalid = || io::Error::other("invalid model release");
        let siblings = hub["siblings"].as_array().ok_or_else(invalid)?;
        let mut release = Self::initial();
        release.revision = hub["sha"].as_str().ok_or_else(invalid)?.into();
        for file in &mut release.files {
            let entry = siblings
                .iter()
                .find(|e| e["rfilename"].as_str() == Some(&file.name))
                .ok_or_else(invalid)?;
            let hash = entry["lfs"]["sha256"]
                .as_str()
                .or(entry["blobId"].as_str())
                .ok_or_else(invalid)?;
            file.hash = hash.to_owned();
            file.size = entry["size"].as_u64().ok_or_else(invalid)?;
        }
        if !release.validate() {
            return Err(invalid());
        }
        Ok(release)
    }

    pub fn install(&self, root: &Path) -> io::Result<()> {
        self.install_with(root, |file, path, lock| {
            file.fetch(path, &self.revision, lock)
        })
    }

    fn install_with(
        &self,
        root: &Path,
        fetch: impl Fn(&Asset, &Path, &fs::File) -> io::Result<()>,
    ) -> io::Result<()> {
        fs::create_dir_all(root)?;
        // An interrupted download and another instance opening this data directory share the lock.
        let lock = fs::OpenOptions::new()
            .create(true)
            .truncate(false)
            .write(true)
            .open(root.join("download.lock"))?;
        lock.lock()?;
        if self.ready(root) {
            return Ok(());
        }
        let stage = root.join(format!("{}.partial", self.revision));
        for file in &self.files {
            let path = stage.join(&file.name);
            fs::create_dir_all(path.parent().unwrap_or(&stage))?;
            if file.verified(&path)? {
                continue;
            }
            if path.exists() && fs::metadata(&path)?.len() >= file.size {
                fs::remove_file(&path)?;
            }
            fetch(file, &path, &lock)?;
            if !file.verified(&path)? {
                fs::remove_file(&path)?;
                return Err(io::Error::other("voice download failed its checksum"));
            }
        }
        fs::write(stage.join(VERIFIED), serde_json::to_vec(self)?)?;
        let dest = self.directory(root);
        if dest.exists() {
            fs::remove_dir_all(&dest)?;
        }
        fs::rename(stage, dest)?;
        self.prune_older(root);
        Ok(())
    }
}

fn curl() -> Command {
    let mut cmd = Command::new("/usr/bin/curl");
    cmd.args([
        "-q",
        "--fail",
        "--location",
        "--silent",
        "--show-error",
        "--proto",
        "=https",
        "--proto-redir",
        "=https",
        "--connect-timeout",
        "10",
    ]);
    cmd
}

impl Asset {
    fn fetch(&self, path: &Path, revision: &str, lock: &fs::File) -> io::Result<()> {
        let route = if self.hash.len() == 64 {
            "resolve"
        } else {
            "raw"
        };
        let url = format!("{REPO}/{route}/{}/{}", revision, self.name);
        let run = |resume: bool| -> io::Result<bool> {
            let mut cmd = curl();
            // If the desk exits mid-transfer, the writer holds the same flock until curl exits.
            cmd.stdin(lock.try_clone()?);
            if resume {
                cmd.args(["--continue-at", "-"]);
            }
            Ok(cmd
                .args([
                    "--retry",
                    "2",
                    "--speed-limit",
                    "1000",
                    "--speed-time",
                    "60",
                    "--max-filesize",
                    &self.size.to_string(),
                    "--output",
                ])
                .arg(path)
                .arg(&url)
                .status()?
                .success())
        };
        let partial = path.exists();
        if !(run(partial)? || partial && run(false)?) {
            return Err(io::Error::other("voice download interrupted"));
        }
        Ok(())
    }

    fn verified(&self, path: &Path) -> io::Result<bool> {
        let mut file = match fs::File::open(path) {
            Ok(f) => f,
            Err(e) if e.kind() == io::ErrorKind::NotFound => return Ok(false),
            Err(e) => return Err(e),
        };
        if file.metadata()?.len() != self.size {
            return Ok(false);
        }
        let hash = if self.hash.len() == 64 {
            let mut digest = Sha256::new();
            let mut buf = [0; 64 * 1024];
            loop {
                let n = file.read(&mut buf)?;
                if n == 0 {
                    break;
                }
                digest.update(&buf[..n]);
            }
            hex::encode(digest.finalize())
        } else {
            let mut bytes = Vec::new();
            file.read_to_end(&mut bytes)?;
            let mut digest = sha1::Sha1::new();
            digest.update(format!("blob {}\0", self.size));
            digest.update(&bytes);
            hex::encode(digest.finalize())
        };
        Ok(hash == self.hash)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn retry_uses_verified_partial_files_and_only_publishes_a_complete_release() {
        let root = tempfile::tempdir().unwrap();
        let mut release = Release::initial();
        for f in &mut release.files {
            f.size = 5;
            f.hash = "b6fc4c620b67d95f953a5c1c1230aaab5db5a1b0".into();
        }
        let fetched = std::cell::RefCell::new(Vec::new());
        let fetch = |asset: &Asset, path: &Path, _lock: &fs::File| {
            fetched.borrow_mut().push(asset.name.clone());
            fs::write(path, b"hello")
        };
        assert!(
            release
                .install_with(root.path(), |asset, path, lock| {
                    if asset.name == "merges.txt" {
                        fs::write(path, b"he")?;
                        return Err(io::Error::other("offline"));
                    }
                    fetch(asset, path, lock)
                })
                .is_err()
        );
        assert!(!release.ready(root.path()));
        release.install_with(root.path(), fetch).unwrap();
        assert!(release.ready(root.path()));
        assert_eq!(
            *fetched.borrow(),
            release
                .files
                .iter()
                .map(|f| f.name.clone())
                .collect::<Vec<_>>()
        );
        release
            .install_with(root.path(), |_, _, _| panic!("already installed"))
            .unwrap();
    }
    #[test]
    fn only_verified_weights_are_retired_after_an_upgrade() {
        let root = tempfile::tempdir().unwrap();
        let old = Release::initial();
        let dir = old.directory(root.path());
        fs::create_dir_all(dir.join("speech_tokenizer")).unwrap();
        for f in &old.files {
            fs::write(dir.join(&f.name), "old weight").unwrap();
        }
        fs::write(dir.join(VERIFIED), serde_json::to_vec(&old).unwrap()).unwrap();
        fs::write(dir.join("person.txt"), "keep").unwrap();
        let other = root.path().join("f".repeat(40));
        fs::create_dir(&other).unwrap();
        fs::write(other.join("model.safetensors"), "keep").unwrap();
        let mut current = old.clone();
        current.revision = "0".repeat(40);
        current.prune_older(root.path());
        assert!(!dir.join("model.safetensors").exists());
        assert!(other.join("model.safetensors").is_file() && dir.join("person.txt").is_file());
    }

    #[test]
    #[ignore = "set ERIS_TEST_MODEL to the official weights to verify the complete offline installation"]
    fn verify_official_snapshot_and_consent_before_use() {
        use crate::{Hardware, Voice};
        let model = PathBuf::from(std::env::var_os("ERIS_TEST_MODEL").expect("model directory"));
        let root = tempfile::tempdir().unwrap();
        let release = Release::initial();
        let stage = root.path().join(format!("{}.partial", release.revision));
        for file in &release.files {
            let dest = stage.join(&file.name);
            fs::create_dir_all(dest.parent().unwrap()).unwrap();
            fs::hard_link(model.join(&file.name), dest).unwrap();
        }
        release
            .install_with(root.path(), |_, _, _| panic!("unexpected network request"))
            .unwrap();
        let voice = Voice::open(
            root.path().into(),
            Hardware {
                apple_silicon: true,
                memory: 16 << 30,
            },
        );
        assert!(voice.approved_model().is_none());
        let version = voice.status().version;
        voice.choose(&version, Some(true), None).unwrap();
        assert_eq!(voice.approved_model(), Some(release.directory(root.path())));
    }

    #[test]
    fn a_bad_checksum_never_publishes_a_release() {
        let root = tempfile::tempdir().unwrap();
        let mut release = Release::initial();
        release.files[0].size = 5;
        assert!(
            release
                .install_with(root.path(), |_, path, _| fs::write(path, b"wrong"))
                .is_err()
        );
        assert!(!release.directory(root.path()).exists());
    }
    #[test]
    fn only_complete_fixed_model_files_are_accepted() {
        let mut release = Release::initial();
        assert!(release.validate());
        release.files[0].name = "../oops".into();
        assert!(!release.validate());
    }
    #[test]
    fn downloaded_data_must_match_its_object_hash_and_size() {
        let tmp = tempfile::NamedTempFile::new().unwrap();
        fs::write(tmp.path(), b"hello").unwrap();
        let f = Asset {
            name: "test".into(),
            size: 5,
            hash: "b6fc4c620b67d95f953a5c1c1230aaab5db5a1b0".into(),
        };
        assert!(f.verified(tmp.path()).unwrap());
        fs::write(tmp.path(), b"hallo").unwrap();
        assert!(!f.verified(tmp.path()).unwrap());
    }
}

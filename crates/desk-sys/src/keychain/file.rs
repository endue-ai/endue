//! A keychain in one file, for development builds (ADR 0730). Each new development build has a new
//! code hash, and the macOS login Keychain asks for the person's password whenever a build it has not
//! seen reads a secret: a self-signed development certificate carries no Team ID, so the Keychain
//! ties each item to the hash of the build that made it. The file is a JSON object of account to
//! secret, kept to its owner alone (0600 on Unix) and replaced whole on every write.

use std::collections::BTreeMap;
use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, MutexGuard};

use super::Keychain;
use crate::{Error, ErrorCode};

/// The secrets of one service in one file. A missing file holds nothing.
#[derive(Debug)]
pub struct FileKeychain {
    path: PathBuf,
    lock: Mutex<()>,
}

impl FileKeychain {
    /// The keychain kept at `path`. Nothing is read or written until the first call.
    pub fn new(path: impl Into<PathBuf>) -> Self {
        Self {
            path: path.into(),
            lock: Mutex::new(()),
        }
    }

    /// The file the secrets are kept in.
    pub fn path(&self) -> &Path {
        &self.path
    }

    fn guard(&self) -> MutexGuard<'_, ()> {
        self.lock
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
    }

    fn read(&self) -> Result<BTreeMap<String, String>, Error> {
        let text = match fs::read_to_string(&self.path) {
            Ok(text) => text,
            Err(err) if err.kind() == std::io::ErrorKind::NotFound => return Ok(BTreeMap::new()),
            Err(err) => return Err(self.failure(&err)),
        };
        if text.trim().is_empty() {
            return Ok(BTreeMap::new());
        }
        serde_json::from_str(&text).map_err(|err| self.failure(&err))
    }

    fn write(&self, secrets: &BTreeMap<String, String>) -> Result<(), Error> {
        let text = serde_json::to_string_pretty(secrets).map_err(|err| self.failure(&err))?;
        if let Some(folder) = self.path.parent() {
            fs::create_dir_all(folder).map_err(|err| self.failure(&err))?;
        }
        let mut next = self.path.clone().into_os_string();
        next.push(".next");
        let next = PathBuf::from(next);
        let mut options = fs::OpenOptions::new();
        options.write(true).create(true).truncate(true);
        #[cfg(unix)]
        {
            use std::os::unix::fs::OpenOptionsExt;
            options.mode(0o600);
        }
        let mut file = options.open(&next).map_err(|err| self.failure(&err))?;
        file.write_all(text.as_bytes())
            .and_then(|()| file.sync_all())
            .map_err(|err| self.failure(&err))?;
        drop(file);
        fs::rename(&next, &self.path).map_err(|err| self.failure(&err))
    }

    fn failure(&self, err: &dyn std::fmt::Display) -> Error {
        Error::new(
            ErrorCode::IoError,
            format!("{}: {err}", self.path.display()),
        )
    }
}

impl Keychain for FileKeychain {
    fn get(&self, account: &str) -> Result<Option<String>, Error> {
        let _guard = self.guard();
        Ok(self.read()?.get(account).cloned())
    }

    fn set(&self, account: &str, secret: &str) -> Result<(), Error> {
        let _guard = self.guard();
        let mut secrets = self.read()?;
        secrets.insert(account.to_owned(), secret.to_owned());
        self.write(&secrets)
    }

    fn delete(&self, account: &str) -> Result<(), Error> {
        let _guard = self.guard();
        let mut secrets = self.read()?;
        if secrets.remove(account).is_some() {
            self.write(&secrets)?;
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn scratch() -> PathBuf {
        let dir = std::env::temp_dir().join(format!(
            "desk-file-keychain-{}-{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .map(|d| d.as_nanos())
                .unwrap_or_default()
        ));
        dir.join("keychain.json")
    }

    #[test]
    fn keeps_replaces_and_forgets_a_secret() {
        let path = scratch();
        let keychain = FileKeychain::new(&path);
        assert_eq!(keychain.get("endue-id").ok(), Some(None));
        assert!(keychain.delete("endue-id").is_ok());
        assert!(keychain.set("endue-id", "one").is_ok());
        assert!(keychain.set("endue-id", "two").is_ok());
        assert!(keychain.set("db:main", "pw").is_ok());
        // A second keychain over the same file reads what the first kept: it outlives the process.
        let again = FileKeychain::new(&path);
        assert_eq!(again.get("endue-id").ok(), Some(Some("two".to_owned())));
        assert!(again.delete("endue-id").is_ok());
        assert_eq!(keychain.get("endue-id").ok(), Some(None));
        assert_eq!(keychain.get("db:main").ok(), Some(Some("pw".to_owned())));
        if let Some(dir) = path.parent() {
            let _ = fs::remove_dir_all(dir);
        }
    }

    #[cfg(unix)]
    #[test]
    fn the_file_is_its_owners_alone() {
        use std::os::unix::fs::PermissionsExt;
        let path = scratch();
        let keychain = FileKeychain::new(&path);
        assert!(keychain.set("endue-id", "secret").is_ok());
        let mode = fs::metadata(&path)
            .map(|m| m.permissions().mode() & 0o777)
            .ok();
        assert_eq!(mode, Some(0o600));
        if let Some(dir) = path.parent() {
            let _ = fs::remove_dir_all(dir);
        }
    }

    #[test]
    fn a_broken_file_is_an_io_error() {
        let path = scratch();
        if let Some(dir) = path.parent() {
            let _ = fs::create_dir_all(dir);
        }
        let _ = fs::write(&path, "not json");
        let keychain = FileKeychain::new(&path);
        let code = keychain.get("endue-id").err().map(|err| err.code);
        assert_eq!(code, Some(ErrorCode::IoError));
        if let Some(dir) = path.parent() {
            let _ = fs::remove_dir_all(dir);
        }
    }
}

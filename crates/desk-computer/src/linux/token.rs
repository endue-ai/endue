//! The RemoteDesktop portal's restore token, kept between starts so the portal does not ask the
//! person every time the desk starts (persist mode 2: until the person revokes it). It lives in
//! the desk's data folder, `$XDG_DATA_HOME/ai.endue.desktop` (else `~/.local/share/…`), where
//! `desk_ipc::data_dir` keeps the app's other state, readable by this user alone.

use std::fs;
use std::io::Write;
use std::os::unix::fs::{OpenOptionsExt, PermissionsExt};
use std::path::PathBuf;

use crate::{Error, ErrorCode};

/// The desk's data folder name, as `desk_ipc::APP_ID`.
const APP_ID: &str = "ai.endue.desktop";
/// The token's file in it.
const FILE: &str = "computer-portal-token";
/// Tokens are UUIDs; anything much longer is not one.
const MAX_LEN: usize = 256;

/// Where the token is kept.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct TokenStore {
    path: Option<PathBuf>,
}

impl TokenStore {
    /// The desk's own: `$XDG_DATA_HOME/ai.endue.desktop/computer-portal-token`.
    pub(crate) fn desk() -> Self {
        Self::under(desk_env::XDG_DATA_HOME.get(), desk_env::HOME.get())
    }

    /// In the data folder `XDG_DATA_HOME` names when it is absolute, else `home/.local/share`.
    pub(crate) fn under(data_home: Option<PathBuf>, home: Option<PathBuf>) -> Self {
        let data = data_home
            .filter(|path| path.is_absolute())
            .or_else(|| home.map(|home| home.join(".local/share")));
        Self {
            path: data.map(|data| data.join(APP_ID).join(FILE)),
        }
    }

    #[cfg(test)]
    pub(crate) fn path(&self) -> Option<&std::path::Path> {
        self.path.as_deref()
    }

    /// The kept token, if there is a readable one.
    pub(crate) fn read(&self) -> Option<String> {
        let text = fs::read_to_string(self.path.as_ref()?).ok()?;
        let token = text.trim();
        let ok = !token.is_empty()
            && token.len() <= MAX_LEN
            && !token.chars().any(|c| c.is_control() || c.is_whitespace());
        ok.then(|| token.to_owned())
    }

    /// Keep `token` in place of any other, readable and writable by this user alone.
    pub(crate) fn write(&self, token: &str) -> Result<(), Error> {
        let path = self.path.as_ref().ok_or_else(|| {
            Error::new(
                ErrorCode::IoError,
                "the portal's permission cannot be kept: neither XDG_DATA_HOME nor HOME is set",
            )
        })?;
        let failed = |e: std::io::Error| {
            Error::new(
                ErrorCode::IoError,
                format!("keeping the portal's permission in {}: {e}", path.display()),
            )
        };
        if let Some(folder) = path.parent() {
            fs::create_dir_all(folder).map_err(failed)?;
        }
        let partial = path.with_extension("partial");
        let mut file = fs::OpenOptions::new()
            .write(true)
            .create(true)
            .truncate(true)
            .mode(0o600)
            .open(&partial)
            .map_err(failed)?;
        file.set_permissions(fs::Permissions::from_mode(0o600))
            .map_err(failed)?;
        file.write_all(token.as_bytes()).map_err(failed)?;
        file.sync_all().map_err(failed)?;
        fs::rename(&partial, path).map_err(failed)
    }

    /// Forget the token: the portal refused it, or the person revoked it.
    pub(crate) fn forget(&self) {
        if let Some(path) = &self.path {
            let _ = fs::remove_file(path);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::Path;

    fn temp() -> PathBuf {
        let dir = std::env::temp_dir().join(format!(
            "desk-computer-token-{}-{:?}",
            std::process::id(),
            std::thread::current().id()
        ));
        let _ = fs::remove_dir_all(&dir);
        dir
    }

    #[test]
    fn the_restore_token_is_kept_between_starts() {
        let data = temp();
        let store = TokenStore::under(Some(data.clone()), None);
        assert_eq!(
            store.path(),
            Some(
                data.join("ai.endue.desktop/computer-portal-token")
                    .as_path()
            )
        );
        assert_eq!(store.read(), None);
        store.write("a4b1c2d3-0000-4000-8000-000000000001").unwrap();
        let again = TokenStore::under(Some(data.clone()), None);
        assert_eq!(
            again.read().as_deref(),
            Some("a4b1c2d3-0000-4000-8000-000000000001")
        );
        let mode = fs::metadata(store.path().unwrap())
            .unwrap()
            .permissions()
            .mode();
        assert_eq!(mode & 0o777, 0o600);
        store.write("second").unwrap();
        assert_eq!(again.read().as_deref(), Some("second"));
        store.forget();
        assert_eq!(again.read(), None);
        fs::write(store.path().unwrap(), "two words\n").unwrap();
        assert_eq!(store.read(), None, "a token holds no white space");
        let _ = fs::remove_dir_all(&data);
    }

    #[test]
    fn the_data_folder_falls_back_to_home() {
        let store = TokenStore::under(Some("relative".into()), Some("/home/someone".into()));
        assert_eq!(
            store.path(),
            Some(Path::new(
                "/home/someone/.local/share/ai.endue.desktop/computer-portal-token"
            ))
        );
        let none = TokenStore::under(None, None);
        assert_eq!(none.path(), None);
        assert_eq!(none.write("x").unwrap_err().code, ErrorCode::IoError);
    }
}

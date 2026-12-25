//! What the app supplies to the updater: how it reaches the release origin, how it installs a build,
//! what it knows about itself, and the person's settings.

use serde::{Deserialize, Serialize};

use crate::error::UpdateError;
use crate::status::{Channel, Chosen};

/// How the updater reaches the release origin.
pub trait Transport: Send + Sync {
    /// The bytes at `url`, whole: an index, a manifest or a signature.
    fn get(&self, url: &str) -> Result<Vec<u8>, UpdateError>;
    /// The artifact at `url`, calling `progress(received, total)` as bytes arrive.
    fn download(
        &self,
        url: &str,
        progress: &mut dyn FnMut(u64, Option<u64>),
    ) -> Result<Vec<u8>, UpdateError>;

    /// `download`, refused once more than `limit` bytes arrive: an official app's bundle, asked for
    /// at most its listed size and one byte more. This default reads the whole artifact before it
    /// measures it; a transport that streams (`Https`) stops reading at the limit instead.
    fn download_at_most(
        &self,
        url: &str,
        limit: u64,
        progress: &mut dyn FnMut(u64, Option<u64>),
    ) -> Result<Vec<u8>, UpdateError> {
        let bytes = self.download(url, progress)?;
        if !u64::try_from(bytes.len()).is_ok_and(|got| got <= limit) {
            return Err(past_limit(url, limit));
        }
        Ok(bytes)
    }
}

/// A download that ran past the bytes its caller asked for.
pub(crate) fn past_limit(url: &str, limit: u64) -> UpdateError {
    UpdateError::Digest(format!("{url} ran past the {limit} bytes asked for"))
}

/// How the app installs a build.
pub trait Installer: Send + Sync {
    /// Get ready to install `chosen` once it is staged, and again after a restart. A failure only
    /// means `install` has to get ready itself.
    fn prepare(&self, _chosen: &Chosen) -> Result<(), UpdateError> {
        Ok(())
    }

    /// Install `bytes`, the verified artifact of `chosen`, and restart into it. Returns `Ok` only
    /// when the restart is under way.
    fn install(&self, chosen: &Chosen, bytes: &[u8]) -> Result<(), UpdateError>;

    /// Why the last install of `chosen` did not go in, when it ran after the desk had quit (a
    /// Windows installer whose elevation prompt was declined) and left word. Asked once, as the
    /// updater starts with `chosen` still staged; the answer shows as `failed` with the build staged.
    fn last_attempt(&self, _chosen: &Chosen) -> Option<String> {
        None
    }
}

/// What the desk holds as its own (ADR 0864): asked when a build downloads, never on a schedule.
pub trait Held: Send + Sync {
    /// Each app under one of the desk's own names that the installer carries or that passed the
    /// official check.
    fn held(&self) -> Vec<HeldApp>;
}

/// One app the desk holds as its own, as `held.json` names it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct HeldApp {
    pub id: String,
    /// The digest of an official app's bundle; none for the installer's app.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub sha256: Option<String>,
    /// What the app holds, each as `specs/app/v0` Permission writes it.
    #[serde(default)]
    pub permissions: Vec<serde_json::Value>,
}

/// What the app tells the updater about itself.
#[derive(Debug, Clone)]
pub struct Config {
    /// The release origin, such as `https://releases.endue.ai/desk`.
    pub base: String,
    /// The updater's minisign public key, base64 as Tauri writes it.
    pub pubkey: String,
    /// The running build's version and commit.
    pub version: String,
    pub commit: Option<String>,
    /// This desk's targets, most specific first: `linux-x86_64-deb`, then `linux-x86_64`.
    pub targets: Vec<String>,
    /// The updates folder, `<data>/updates`.
    pub dir: std::path::PathBuf,
}

/// The person's update settings (`desk.update.*`).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Prefs {
    pub channel: Channel,
    /// Download a chosen build without asking.
    pub auto: bool,
    /// Check by the schedule; a person's `check` runs either way.
    pub check: bool,
}

impl Default for Prefs {
    fn default() -> Self {
        Self {
            channel: Channel::Stable,
            auto: true,
            check: true,
        }
    }
}

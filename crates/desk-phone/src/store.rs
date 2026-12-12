//! `phone.json` in the desk's data folder (ADR 0645): whether the page is switched on, the port it
//! listened on, and each paired phone with its key. This device's alone, never in init.yaml, which
//! other computers sync. Written whole through a temporary file, readable by its owner only. A file
//! that does not read is kept as `phone.json.broken` and the page starts off with no phones.

use std::fs;
use std::io::{self, Write};
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};

/// The port the page asks for first; another free one when it is taken, kept for next time.
pub const DEFAULT_PORT: u16 = 47321;
/// The most phones paired at once.
pub const MAX_DEVICES: usize = 8;

/// A paired phone as the file keeps it.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Device {
    pub id: String,
    pub name: String,
    /// Its key, unpadded base64url.
    pub key: String,
    pub paired_at: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub seen_at: Option<String>,
}

/// The file.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PhoneFile {
    pub version: u32,
    #[serde(default)]
    pub enabled: bool,
    #[serde(default = "default_port")]
    pub port: u16,
    #[serde(default)]
    pub devices: Vec<Device>,
}

fn default_port() -> u16 {
    DEFAULT_PORT
}

impl Default for PhoneFile {
    fn default() -> Self {
        Self {
            version: 1,
            enabled: false,
            port: DEFAULT_PORT,
            devices: Vec::new(),
        }
    }
}

/// The file and where it lives; `None` keeps it in memory only.
#[derive(Debug, Default)]
pub struct Store {
    path: Option<PathBuf>,
    pub file: PhoneFile,
}

impl Store {
    /// Read `path`, or start empty when it is missing or does not read.
    pub fn open(path: Option<PathBuf>) -> Self {
        let file = path.as_deref().map(read).unwrap_or_default();
        Self { path, file }
    }

    /// Write the file whole.
    pub fn save(&self) -> io::Result<()> {
        let Some(path) = &self.path else {
            return Ok(());
        };
        if let Some(parent) = path.parent() {
            fs::create_dir_all(parent)?;
        }
        let text = serde_json::to_vec_pretty(&self.file).map_err(io::Error::other)?;
        let temporary = path.with_extension("json.tmp");
        let _ = fs::remove_file(&temporary);
        let mut out = owner_only(&temporary)?;
        out.write_all(&text)?;
        out.write_all(b"\n")?;
        out.sync_all()?;
        drop(out);
        fs::rename(&temporary, path)
    }

    pub fn device(&self, id: &str) -> Option<&Device> {
        self.file.devices.iter().find(|d| d.id == id)
    }
}

fn read(path: &Path) -> PhoneFile {
    let Ok(text) = fs::read(path) else {
        return PhoneFile::default();
    };
    match serde_json::from_slice::<PhoneFile>(&text) {
        Ok(mut file) => {
            file.devices.truncate(MAX_DEVICES);
            file
        }
        Err(_) => {
            let _ = fs::rename(path, path.with_extension("json.broken"));
            PhoneFile::default()
        }
    }
}

#[cfg(unix)]
fn owner_only(path: &PathBuf) -> io::Result<fs::File> {
    use std::os::unix::fs::OpenOptionsExt;
    fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .mode(0o600)
        .open(path)
}

#[cfg(not(unix))]
fn owner_only(path: &PathBuf) -> io::Result<fs::File> {
    // The data folder is in the person's profile, which only they and the system can read.
    fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(path)
}

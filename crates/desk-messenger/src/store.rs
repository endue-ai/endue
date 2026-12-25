//! `messenger.json` in the desk's data folder (ADR 0960): the bot's name, the paired chat and the
//! last message read. This device's alone, never in init.yaml, and never the bot's token, which is
//! in the OS keychain. Written whole through a temporary file, readable by its owner only. A file
//! that does not read is kept as `messenger.json.broken` and the chat starts off.

use std::fs;
use std::io::{self, Write};
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};

/// The bot as the messenger names it.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct Bot {
    pub username: String,
    pub name: String,
}

/// The paired private chat: its number, the person's, their shown name and when it paired.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Chat {
    pub chat: i64,
    pub user: i64,
    pub name: String,
    pub paired_at: String,
}

/// The file.
#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Kept {
    pub version: u32,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub bot: Option<Bot>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub chat: Option<Chat>,
    /// The next update to read. Kept before an update is acted on, so a line is done at most once
    /// even when the desk dies in the middle of it.
    #[serde(default)]
    pub next: i64,
}

/// The file and where it lives; `None` keeps it in memory only.
#[derive(Debug, Default)]
pub struct Store {
    path: Option<PathBuf>,
    pub kept: Kept,
}

impl Store {
    /// Read `path`, or start empty when it is missing or does not read.
    pub fn open(path: Option<PathBuf>) -> Self {
        let kept = path.as_deref().map(read).unwrap_or_default();
        Self { path, kept }
    }

    /// Write the file whole; what holds in memory holds for this run even if the disk refused it.
    pub fn save(&self) {
        let Some(path) = &self.path else {
            return;
        };
        let _ = write(path, &self.kept);
    }
}

fn write(path: &Path, kept: &Kept) -> io::Result<()> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)?;
    }
    let mut text = serde_json::to_vec_pretty(kept).map_err(io::Error::other)?;
    text.push(b'\n');
    let temporary = path.with_extension("json.tmp");
    let _ = fs::remove_file(&temporary);
    let mut options = fs::OpenOptions::new();
    options.write(true).create_new(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options.mode(0o600);
    }
    let mut out = options.open(&temporary)?;
    out.write_all(&text)?;
    out.sync_all()?;
    drop(out);
    fs::rename(&temporary, path)
}

fn read(path: &Path) -> Kept {
    let Ok(text) = fs::read(path) else {
        return Kept::default();
    };
    serde_json::from_slice(&text).unwrap_or_else(|_| {
        let _ = fs::rename(path, path.with_extension("json.broken"));
        Kept::default()
    })
}

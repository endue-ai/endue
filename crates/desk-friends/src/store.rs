//! `friends.json` in the desk's data folder (ADR 0963): this Eris's handle, the friends, who waits
//! for whose yes, and the messages whose answer is still to come, so that a restart loses none. This
//! device's alone, never in init.yaml, and never the relay's token, which is in the OS keychain.
//! Written whole through a temporary file, readable by its owner only. A file that does not read is
//! kept as `friends.json.broken` and nobody is known.

use std::fs;
use std::io::{self, Write};
use std::path::{Path, PathBuf};

use desk_bridge::{Friend, FriendMessage, FriendWaiting};
use serde::{Deserialize, Serialize};

/// This Eris on the relay.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct Me {
    pub agent: String,
    pub address: String,
    pub handle: String,
    /// The person's name, as friends see it.
    pub name: String,
}

/// Somebody this Eris asked to know.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct Asked {
    pub handle: String,
    pub address: String,
    pub at: String,
    #[serde(default)]
    pub refused: bool,
}

/// Somebody who asks to know this Eris; `task` is their own message, when it came already.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Waiting {
    pub who: FriendWaiting,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub task: Option<String>,
}

/// A message whose answer is still to come.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Sending {
    /// Its number on this desk.
    pub task: String,
    pub to: String,
    pub message: FriendMessage,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub until: Option<String>,
    /// Its number on the relay, once that took it.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub relayed: Option<String>,
}

/// The file.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct Kept {
    pub version: u32,
    pub on: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub me: Option<Me>,
    pub friends: Vec<Friend>,
    pub asked: Vec<Asked>,
    pub waiting: Vec<Waiting>,
    pub sending: Vec<Sending>,
}

/// The file and where it lives; `None` keeps it in memory only.
#[derive(Debug, Default)]
pub struct Store {
    path: Option<PathBuf>,
    pub kept: Kept,
    /// How often the person answered somebody who waits, in this run: who waited before an answer is
    /// not read from a list that was asked for then.
    pub said: u64,
}

impl Store {
    /// Read `path`, or start empty when it is missing or does not read.
    pub fn open(path: Option<PathBuf>) -> Self {
        let kept = path.as_deref().map(read).unwrap_or_default();
        Self {
            path,
            kept,
            said: 0,
        }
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

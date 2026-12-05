//! The files beside facts and episodes: `lessons/<device>.jsonl` and `gone/<device>.jsonl`, which a
//! later sync merges by taking every device's file, and `local/`, which never leaves this computer
//! (`device`, the id of this folder's computer, and `scores.jsonl`). A device appends only to its
//! own files, so two computers never write the same file. A line that does not parse is skipped.

use std::fs::{self, OpenOptions};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::time::SystemTime;

use serde::Serialize;
use serde::de::DeserializeOwned;

use crate::MemoryError;
use crate::files::io;

pub const LESSONS: &str = "lessons";
pub const GONE: &str = "gone";
pub const LOCAL: &str = "local";
const DEVICE: &str = "device";
pub const SCORES: &str = "scores.jsonl";

const DIGITS: &[u8; 36] = b"0123456789abcdefghijklmnopqrstuvwxyz";

/// This folder's device id, made on first use and kept in `local/device`.
pub fn device(dir: &Path) -> Result<String, MemoryError> {
    let local = dir.join(LOCAL);
    let path = local.join(DEVICE);
    if let Ok(text) = fs::read_to_string(&path) {
        let id = text.trim();
        let tail = id.strip_prefix("dev_").unwrap_or_default();
        let known = (8..=40).contains(&tail.len())
            && tail
                .bytes()
                .all(|b| b.is_ascii_digit() || b.is_ascii_lowercase());
        if known {
            return Ok(id.to_owned());
        }
    }
    fs::create_dir_all(&local).map_err(|e| io(&local, e))?;
    let mut random = [0u8; 16];
    getrandom::fill(&mut random).map_err(|e| MemoryError::Io(format!("no random bytes: {e}")))?;
    let tail: String = random
        .iter()
        .map(|b| char::from(DIGITS[usize::from(*b) % 36]))
        .collect();
    let id = format!("dev_{tail}");
    fs::write(&path, format!("{id}\n")).map_err(|e| io(&path, e))?;
    Ok(id)
}

/// Append one record as a line of `folder/<name>`.
pub fn append<T: Serialize>(folder: &Path, name: &str, record: &T) -> Result<(), MemoryError> {
    fs::create_dir_all(folder).map_err(|e| io(folder, e))?;
    let path = folder.join(name);
    let mut line =
        serde_json::to_string(record).map_err(|e| MemoryError::Invalid(e.to_string()))?;
    line.push('\n');
    let mut file = OpenOptions::new()
        .create(true)
        .append(true)
        .open(&path)
        .map_err(|e| io(&path, e))?;
    file.write_all(line.as_bytes()).map_err(|e| io(&path, e))
}

/// Replace `folder/<name>` with these records, through a temporary file and a rename.
pub fn rewrite<T: Serialize>(folder: &Path, name: &str, records: &[T]) -> Result<(), MemoryError> {
    fs::create_dir_all(folder).map_err(|e| io(folder, e))?;
    let mut text = String::new();
    for record in records {
        text.push_str(
            &serde_json::to_string(record).map_err(|e| MemoryError::Invalid(e.to_string()))?,
        );
        text.push('\n');
    }
    let path = folder.join(name);
    let temporary = path.with_extension("tmp");
    fs::write(&temporary, text).map_err(|e| io(&temporary, e))?;
    fs::rename(&temporary, &path).map_err(|e| io(&path, e))
}

/// The `.jsonl` files of `folder`, by name.
pub fn logs(folder: &Path) -> Vec<PathBuf> {
    let mut found: Vec<PathBuf> = fs::read_dir(folder)
        .into_iter()
        .flatten()
        .flatten()
        .map(|entry| entry.path())
        .filter(|path| path.extension().is_some_and(|ext| ext == "jsonl"))
        .collect();
    found.sort();
    found
}

/// Every record of one `.jsonl` file that parses.
pub fn read<T: DeserializeOwned>(path: &Path) -> Vec<T> {
    fs::read_to_string(path)
        .unwrap_or_default()
        .lines()
        .filter_map(|line| serde_json::from_str(line).ok())
        .collect()
}

/// Names, sizes and times of a folder's logs: changes when any is written or synced in.
pub fn fingerprint(folder: &Path) -> String {
    logs(folder)
        .iter()
        .filter_map(|path| {
            let meta = fs::metadata(path).ok()?;
            let modified = meta
                .modified()
                .ok()
                .and_then(|t| t.duration_since(SystemTime::UNIX_EPOCH).ok())
                .map_or(0, |d| d.as_nanos());
            Some(format!("{}:{}:{modified}", path.display(), meta.len()))
        })
        .collect::<Vec<_>>()
        .join("|")
}

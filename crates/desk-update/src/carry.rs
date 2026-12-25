//! The official apps a downloaded build carries (ADR 0864): of the apps its signed `release.json`
//! lists in `desk.apps`, the ones this desk holds as its own. A held app whose listed digest is the
//! one the desk has is named and not fetched; every other held app's bundle is fetched and kept as
//! `apps/<id>-<sha256>.desk-app` in the build's folder, beside the list as it was read
//! (`release.json`, `release.json.sig`, `release.json.url`) and `held.json`. Every file is written
//! whole under a temporary name and then renamed. `Carried` reads them back for the start of the
//! version they were carried for.

use std::fs;
use std::io::{self, Read};
use std::path::{Component, Path, PathBuf};

use serde::{Deserialize, Serialize};

use crate::official::{Kept, Official};
use crate::ports::HeldApp;

/// The folder of the carried bundles in a build's folder.
pub const APPS: &str = "apps";
/// The list as it was read: its bytes, its signature and the place it was read at.
pub const LIST: &str = "release.json";
pub const LIST_SIGNATURE: &str = "release.json.sig";
pub const LIST_PLACE: &str = "release.json.url";
/// What the desk held of the listed apps when the build downloaded.
pub const HELD: &str = "held.json";
/// Every name a build carries; the clean-ups leave them in the running build's folder.
pub const CARRIED: [&str; 5] = [APPS, LIST, LIST_SIGNATURE, LIST_PLACE, HELD];
/// The most `held.json` is read to: it names a few dozen apps.
pub const MAX_HELD: u64 = 1024 * 1024;
/// The most the carried list, its signature or its place is read to.
pub const MAX_LIST: u64 = 4 * 1024 * 1024;

/// `held.json`: the build's version and each held app it lists, with what the desk held.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct HeldList {
    pub version: String,
    pub apps: Vec<HeldApp>,
}

/// What a build carries: the listed apps the desk holds, and of those the ones to fetch.
pub(crate) struct Plan {
    pub(crate) list: Official,
    pub(crate) held: Vec<HeldApp>,
    /// Ids whose bundle is fetched, in id order.
    pub(crate) fetch: Vec<String>,
}

impl Plan {
    /// The listed apps of `list` that `held` names. An official app whose digest is the listed one
    /// is not fetched; an installer's app (no digest) always is. None when the desk holds none of
    /// them.
    pub(crate) fn of(list: Official, held: &[HeldApp]) -> Option<Self> {
        let mut named = Vec::new();
        let mut fetch = Vec::new();
        for (id, app) in list.apps() {
            let Some(own) = held.iter().find(|h| h.id == *id) else {
                continue;
            };
            if own.sha256.as_deref() != Some(app.sha256.as_str()) {
                fetch.push(id.clone());
            }
            named.push(own.clone());
        }
        (!named.is_empty()).then_some(Self {
            list,
            held: named,
            fetch,
        })
    }

    /// The bytes of the bundles to fetch, as listed.
    pub(crate) fn bytes(&self) -> u64 {
        let size = |id: &String| self.list.apps().get(id).map_or(0, |app| app.size);
        self.fetch.iter().map(size).fold(0, u64::saturating_add)
    }

    /// The name a fetched bundle of `id` keeps: `<id>-<sha256>.desk-app`. The list's checks hold the
    /// id to the desk's names and the digest to 64 lowercase hex characters, so it names no folder.
    pub(crate) fn file(&self, id: &str) -> Option<String> {
        let app = self.list.apps().get(id)?;
        Some(format!("{id}-{}.desk-app", app.sha256))
    }
}

/// Keep the list as it was read and `held.json` in `folder`.
pub(crate) fn keep_list(folder: &Path, version: &str, plan: &Plan) -> io::Result<()> {
    let kept: &Kept = plan.list.kept();
    write_whole(&folder.join(LIST), &kept.bytes)?;
    write_whole(&folder.join(LIST_SIGNATURE), kept.signature.as_bytes())?;
    write_whole(&folder.join(LIST_PLACE), kept.url.as_bytes())?;
    let held = HeldList {
        version: version.to_owned(),
        apps: plan.held.clone(),
    };
    let text = serde_json::to_vec_pretty(&held).map_err(io::Error::other)?;
    write_whole(&folder.join(HELD), &text)
}

/// Write `bytes` at `path` whole: under a temporary name beside it, then renamed into place.
pub(crate) fn write_whole(path: &Path, bytes: &[u8]) -> io::Result<()> {
    let mut partial = path.as_os_str().to_owned();
    partial.push(".partial");
    fs::write(&partial, bytes)?;
    fs::rename(&partial, path)
}

/// What a build carried, read back from its folder (ADR 0864). Only the names above are read, none
/// through a link, and none past its bound. A file that is not a plain file, or is larger than its
/// bound, is refused with `io::ErrorKind::InvalidData`; any other error is the disk's.
pub struct Carried {
    folder: PathBuf,
}

impl Carried {
    /// The files the build of `version` carried in the updates folder `updates`. None when that
    /// folder holds none of the carried names; refused when the folder is not a plain folder.
    pub fn at(updates: &Path, version: &str) -> io::Result<Option<Self>> {
        let one = |c: Component<'_>| matches!(c, Component::Normal(_));
        let mut parts = Path::new(version).components();
        if !(parts.next().is_some_and(one) && parts.next().is_none()) {
            return Err(refused(format!("{version} names no build's folder")));
        }
        let folder = updates.join(version);
        match fs::symlink_metadata(&folder) {
            Err(e) if e.kind() == io::ErrorKind::NotFound => return Ok(None),
            Err(e) => return Err(e),
            Ok(meta) if !meta.is_dir() => {
                let why = format!("{} is not a plain folder", folder.display());
                return Err(refused(why));
            }
            Ok(_) => {}
        }
        let here = |name: &&str| fs::symlink_metadata(folder.join(name)).is_ok();
        Ok(CARRIED.iter().any(here).then_some(Self { folder }))
    }

    /// The build's folder.
    pub fn folder(&self) -> &Path {
        &self.folder
    }

    /// The list as it was read: its bytes, its signature and the place it was read at, unchecked.
    pub fn list(&self) -> io::Result<Kept> {
        let text = |name: &str| {
            let bytes = read_at_most(&self.folder.join(name), MAX_LIST)?;
            String::from_utf8(bytes).map_err(|_| refused(format!("{name} is not text")))
        };
        Ok(Kept {
            bytes: read_at_most(&self.folder.join(LIST), MAX_LIST)?,
            signature: text(LIST_SIGNATURE)?,
            url: text(LIST_PLACE)?,
        })
    }

    /// `held.json`.
    pub fn held(&self) -> io::Result<HeldList> {
        let bytes = read_at_most(&self.folder.join(HELD), MAX_HELD)?;
        serde_json::from_slice(&bytes).map_err(|e| refused(format!("{HELD} does not read: {e}")))
    }

    /// The names in `apps/`, sorted; a name that is not UTF-8 as it reads lossily, which names no
    /// bundle. None when there is no `apps/`.
    pub fn bundles(&self) -> io::Result<Vec<String>> {
        let apps = self.folder.join(APPS);
        match fs::symlink_metadata(&apps) {
            Err(e) if e.kind() == io::ErrorKind::NotFound => return Ok(Vec::new()),
            Err(e) => return Err(e),
            Ok(meta) if !meta.is_dir() => {
                return Err(refused(format!("{APPS} is not a plain folder")));
            }
            Ok(_) => {}
        }
        let mut names = Vec::new();
        for entry in fs::read_dir(&apps)? {
            names.push(entry?.file_name().to_string_lossy().into_owned());
        }
        names.sort();
        Ok(names)
    }

    /// The bundle `name` in `apps/`, read only when it is a plain file of at most `size` bytes.
    pub fn bundle(&self, name: &str, size: u64) -> io::Result<Vec<u8>> {
        let mut parts = Path::new(name).components();
        let one = parts
            .next()
            .is_some_and(|c| matches!(c, Component::Normal(_)));
        if !one || parts.next().is_some() {
            return Err(refused(format!("{name} names no carried bundle")));
        }
        read_at_most(&self.folder.join(APPS).join(name), size)
    }

    /// Remove the carried files, and the build's folder once it is empty. A file already gone is
    /// not an error.
    pub fn remove(&self) -> io::Result<()> {
        for name in CARRIED {
            let path = self.folder.join(name);
            let removed = match fs::symlink_metadata(&path) {
                Ok(meta) if meta.is_dir() => fs::remove_dir_all(&path),
                Ok(_) => fs::remove_file(&path),
                Err(e) => Err(e),
            };
            match removed {
                Err(e) if e.kind() != io::ErrorKind::NotFound => return Err(e),
                _ => {}
            }
        }
        // Only an empty folder goes.
        let _ = fs::remove_dir(&self.folder);
        Ok(())
    }
}

/// A carried file refused for good.
fn refused(why: String) -> io::Error {
    io::Error::new(io::ErrorKind::InvalidData, why)
}

/// The bytes of the plain file `path`, refused when it is anything else or holds more than `limit`
/// bytes; never more than `limit` and one byte are read.
fn read_at_most(path: &Path, limit: u64) -> io::Result<Vec<u8>> {
    let name = path.file_name().unwrap_or_default().to_string_lossy();
    let meta = fs::symlink_metadata(path)?;
    if !meta.is_file() {
        return Err(refused(format!("{name} is not a plain file")));
    }
    let past = |len: u64| refused(format!("{name} holds {len} bytes, more than {limit}"));
    if meta.len() > limit {
        return Err(past(meta.len()));
    }
    let file = fs::File::open(path)?;
    if !file.metadata()?.is_file() {
        return Err(refused(format!("{name} is not a plain file")));
    }
    let mut bytes = Vec::new();
    file.take(limit.saturating_add(1)).read_to_end(&mut bytes)?;
    let len = u64::try_from(bytes.len()).unwrap_or(u64::MAX);
    if len > limit {
        return Err(past(len));
    }
    Ok(bytes)
}

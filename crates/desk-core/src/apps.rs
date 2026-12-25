//! The app registry: installed app folders, their validation status, revisions and the
//! enabled flags, which are persisted in a small JSON store. init.yaml can hold apps off at
//! start without touching the persisted flags (app.list's `heldOff`). An app with no stored flag
//! starts on, unless its manifest says `autoload`: then it is off until the desk turns it on (ADR
//! 0046). A library (files other apps import) is always on: no flag or hold turns it off. Folders
//! the core writes itself (user themes, ADR 0058) are written beside their place, checked, and only
//! then put in it (`app_landing`, re-exported here).

use std::collections::{BTreeMap, BTreeSet};
use std::fs;
use std::io;
use std::path::{Path, PathBuf};
use std::sync::Arc;

use desk_bridge::{AppHold, AppInfo, AppKind, AppManifest, AppStatus};
use serde::{Deserialize, Serialize};

pub use crate::app_landing::{Landing, fingerprint, land_folder};
use crate::manifest::{fallback_id, inside, validate_dir};
use crate::settings_check::Schemas;

mod install;
mod lookup;
mod on;
mod origin;
pub(crate) mod semver;
mod words;

use on::library;
pub(crate) use origin::Origin;

#[derive(Debug, Clone)]
struct Entry {
    id: String,
    dir: PathBuf,
    origin: Origin,
    revision: u64,
    manifest: Option<AppManifest>,
    error: Option<String>,
}

#[derive(Debug, Default, Serialize, Deserialize)]
struct Store {
    #[serde(default)]
    enabled: BTreeMap<String, bool>,
    #[serde(default, skip_serializing_if = "BTreeSet::is_empty")]
    automatic: BTreeSet<String>,
}

/// Whether `bytes` are an app store file (apps.json).
pub(crate) fn readable(bytes: &[u8]) -> bool {
    crate::state_file::json_as::<Store>(bytes)
}

#[derive(Debug, Default)]
pub struct AppRegistry {
    entries: Vec<Entry>,
    store_path: Option<PathBuf>,
    store: Store,
    /// Held off for this run (init.yaml, safe mode, a quarantine), until set_enabled says otherwise.
    held_off: BTreeMap<String, AppHold>,
    /// The settings `entries` declare, once read.
    schemas: Option<Arc<Schemas>>,
    /// What the apps' commands are called in every language (ADR 0495), once read.
    words: Option<Arc<words::Words>>,
    /// The message catalogs that name an app's commands in the desk's language, once read.
    catalogs: words::Catalogs,
}

impl AppRegistry {
    /// A registry that remembers enabled flags in `store` (a JSON file), or nowhere.
    pub fn new(store: Option<PathBuf>) -> Self {
        let loaded = store
            .as_deref()
            .and_then(|path| fs::read_to_string(path).ok())
            .and_then(|text| serde_json::from_str(&text).ok())
            .unwrap_or_default();
        Self {
            store_path: store,
            store: loaded,
            ..Self::default()
        }
    }

    /// Install (or reinstall) the app in `dir`. Invalid apps are recorded as failed.
    pub fn install(&mut self, dir: &Path, built_in: bool) -> AppInfo {
        self.install_read(dir, Origin::of(built_in), load(dir))
    }

    /// Install every sub-folder of `parent` that has an app.json, in name order.
    pub fn install_children(&mut self, parent: &Path, built_in: bool) -> Vec<AppInfo> {
        let mut dirs: Vec<PathBuf> = fs::read_dir(parent)
            .map(|read| read.flatten().map(|entry| entry.path()).collect())
            .unwrap_or_default();
        dirs.retain(|dir| dir.join("app.json").is_file());
        dirs.sort();
        dirs.iter().map(|dir| self.install(dir, built_in)).collect()
    }

    pub fn remove(&mut self, id: &str) -> bool {
        let before = self.entries.len();
        self.changed();
        self.entries.retain(|e| e.id != id);
        self.entries.len() != before
    }

    /// Re-read an app after its files changed: validation runs again and the revision goes up. An
    /// official app keeps the manifest the check read from its signed bundle (ADR 0861).
    pub fn refresh(&mut self, id: &str) -> Option<AppInfo> {
        let entry = self.entries.iter().find(|e| e.id == id)?.clone();
        if entry.origin == Origin::Official {
            return None;
        }
        let (_, manifest, error) = load(&entry.dir);
        let index = self.entries.iter().position(|e| e.id == id)?;
        self.changed();
        let slot = &mut self.entries[index];
        slot.revision += 1;
        slot.manifest = manifest;
        slot.error = error;
        Some(self.info(index))
    }

    /// Turn an app on or off and remember it. A library stays on and nothing is remembered.
    pub fn set_enabled(&mut self, id: &str, enabled: bool) -> Option<AppInfo> {
        let index = self.entries.iter().position(|e| e.id == id)?;
        self.held_off.remove(id);
        if library(&self.entries[index]) {
            return Some(self.info(index));
        }
        self.store.automatic.remove(id);
        self.store.enabled.insert(id.to_owned(), enabled);
        self.save();
        Some(self.info(index))
    }

    /// Change an eligible app's automatic activation without creating a manual override.
    pub(crate) fn set_automatic(&mut self, id: &str, enabled: bool) -> Option<AppInfo> {
        let index = self.entries.iter().position(|e| e.id == id)?;
        if enabled {
            self.store.automatic.insert(id.to_owned());
        } else {
            self.store.automatic.remove(id);
        }
        self.save();
        Some(self.info(index))
    }

    /// Keep an app disabled for this run without changing its persisted flag, for `hold`'s reason.
    /// A later set_enabled overrides it. A library is never held off.
    pub fn hold_off(&mut self, id: &str, hold: AppHold) -> Option<AppInfo> {
        let index = self.entries.iter().position(|e| e.id == id)?;
        if !library(&self.entries[index]) {
            self.held_off.entry(id.to_owned()).or_insert(hold);
        }
        Some(self.info(index))
    }

    /// Keep an app off for this run in safe mode, a library too (ADR 0061). set_enabled ends it.
    pub fn hold_for_safe_mode(&mut self, id: &str) -> Option<AppInfo> {
        let index = self.entries.iter().position(|e| e.id == id)?;
        self.held_off.insert(id.to_owned(), AppHold::SafeMode);
        Some(self.info(index))
    }

    /// Mark an installed app failed with `why` (a pack that names an app nobody has).
    pub(crate) fn fail(&mut self, id: &str, why: String) -> Option<AppInfo> {
        let index = self.entries.iter().position(|e| e.id == id)?;
        self.entries[index].error = Some(why);
        Some(self.info(index))
    }

    /// On or off as the persisted flag says, this run's holds aside (apps.lock, ADR 0079).
    pub(crate) fn kept_enabled(&self, id: &str) -> Option<bool> {
        let entry = self.entries.iter().find(|e| e.id == id)?;
        Some(self.saved_enabled(entry))
    }

    /// Whether the person turned `id` off: the choice apps.json keeps, installed or not (ADR 0869).
    pub(crate) fn chosen_off(&self, id: &str) -> bool {
        self.store.enabled.get(id) == Some(&false)
    }

    pub fn list(&self) -> Vec<AppInfo> {
        (0..self.entries.len()).map(|i| self.info(i)).collect()
    }

    pub fn get(&self, id: &str) -> Option<AppInfo> {
        let index = self.entries.iter().position(|e| e.id == id)?;
        Some(self.info(index))
    }

    /// The installed apps that are not the installer's and whose folder is directly in `parent`.
    pub fn in_folder(&self, parent: &Path) -> Vec<(String, PathBuf)> {
        let inside = |e: &&Entry| e.origin != Origin::Installer && e.dir.parent() == Some(parent);
        let entries = self.entries.iter().filter(inside);
        entries.map(|e| (e.id.clone(), e.dir.clone())).collect()
    }

    /// Every installed app folder, for watching.
    pub fn folders(&self) -> Vec<(String, PathBuf)> {
        self.entries
            .iter()
            .map(|e| (e.id.clone(), e.dir.clone()))
            .collect()
    }

    /// A file of an installed app, by relative path. Paths that leave the folder are refused.
    pub fn file(&self, id: &str, path: &str) -> io::Result<Vec<u8>> {
        desk_sys::fs::read(&self.path(id, path)?)
    }

    /// Where `file` reads it.
    pub(crate) fn path(&self, id: &str, path: &str) -> io::Result<PathBuf> {
        let entry = self
            .entries
            .iter()
            .find(|e| e.id == id)
            .ok_or_else(|| io::Error::new(io::ErrorKind::NotFound, format!("no app {id}")))?;
        inside(&entry.dir, path).ok_or_else(|| {
            io::Error::new(
                io::ErrorKind::PermissionDenied,
                "path leaves the app folder",
            )
        })
    }

    fn info(&self, index: usize) -> AppInfo {
        let entry = &self.entries[index];
        AppInfo {
            id: entry.id.clone(),
            status: if entry.error.is_none() {
                AppStatus::Ready
            } else {
                AppStatus::Failed
            },
            enabled: self.enabled(entry),
            built_in: entry.origin.own(),
            revision: entry.revision,
            manifest: entry.manifest.clone(),
            error: entry.error.clone(),
            folder: Some(folder(&entry.dir)),
            held_off: self.held_off.get(&entry.id).copied(),
            auto_start: self.auto_start(entry).then_some(true),
            temporary: temporary(&entry.dir).then_some(true),
            // The core's app.list says them (ADR 0930): the registry knows no market or record.
            origin: None,
            installed: None,
        }
    }

    fn save(&self) {
        if let Some(path) = &self.store_path {
            if let Some(parent) = path.parent() {
                let _ = fs::create_dir_all(parent);
            }
            if let Ok(text) = serde_json::to_string_pretty(&self.store) {
                let _ = fs::write(path, text);
            }
        }
    }
}

/// Whether `dir` is one app.save keeps for a while only: a folder of the local apps folder's
/// `.temporary` (ADR 0807).
pub(crate) fn temporary(dir: &Path) -> bool {
    dir.parent().and_then(Path::file_name) == Some(std::ffi::OsStr::new(TEMPORARY))
}

/// The folder of the local apps folder that holds app.save's temporary apps.
pub(crate) const TEMPORARY: &str = ".temporary";

/// The folder as app.list names it: absolute, with forward slashes (a bridge `Path`).
fn folder(dir: &Path) -> String {
    let absolute = std::path::absolute(dir).unwrap_or_else(|_| dir.to_path_buf());
    absolute.to_string_lossy().replace('\\', "/")
}

/// Whether a kind is one of the desk's looks (ADR 0091): a theme or a design system, both data the
/// theme pipeline saves, bundles and installs.
pub fn is_look(kind: AppKind) -> bool {
    matches!(kind, AppKind::Theme | AppKind::DesignSystem)
}

/// Validate a folder: (id, manifest when valid, error when not).
fn load(dir: &Path) -> (String, Option<AppManifest>, Option<String>) {
    match validate_dir(dir) {
        Ok(manifest) => (manifest.id.clone(), Some(manifest), None),
        Err(problems) => (declared_id(dir), None, Some(problems.join("; "))),
    }
}

/// The sub-folders of `parent` with an app.json, in name order, hidden ones (`.name`) left out.
pub fn app_dirs(parent: &Path) -> Vec<PathBuf> {
    let mut dirs: Vec<PathBuf> = fs::read_dir(parent)
        .map(|read| read.flatten().map(|entry| entry.path()).collect())
        .unwrap_or_default();
    dirs.retain(|dir| folder_in(parent, dir).is_some() && dir.join("app.json").is_file());
    dirs.sort();
    dirs
}

/// The folder of `parent` that `path` is in, unless it is hidden (`.name`).
pub fn folder_in(parent: &Path, path: &Path) -> Option<PathBuf> {
    let name = path
        .strip_prefix(parent)
        .ok()?
        .components()
        .next()?
        .as_os_str();
    (!name.to_string_lossy().starts_with('.')).then(|| parent.join(name))
}

/// The id and kind a folder's app.json declares, valid or not.
pub fn declared(dir: &Path) -> Option<(String, String)> {
    let text = fs::read_to_string(dir.join("app.json")).ok()?;
    let value: serde_json::Value = serde_json::from_str(&text).ok()?;
    let field = |name: &str| value[name].as_str().map(str::to_owned);
    Some((field("id")?, field("kind")?))
}

/// The font and image files a theme app's block names, each once.
pub fn theme_files(manifest: &AppManifest) -> BTreeSet<String> {
    let Some(theme) = &manifest.theme else {
        return BTreeSet::new();
    };
    let fonts = theme.r#type.iter().flat_map(|t| t.fonts.iter().flatten());
    let variants = [&theme.light, &theme.dark].into_iter().flatten();
    let images = variants.filter_map(|v| v.backdrop.as_ref()?.image.clone());
    fonts.map(|font| font.src.clone()).chain(images).collect()
}

/// An id inside `local.` from a name, else from `id`'s last part: `Paper & Ink` is `local.paper-ink`.
pub fn local_id(name: &str, id: &str) -> String {
    let clean = |text: &str| {
        let words = text.split(|c: char| !c.is_ascii_alphanumeric());
        let words: Vec<&str> = words.filter(|word| !word.is_empty()).collect();
        let slug: String = words
            .join("-")
            .to_ascii_lowercase()
            .chars()
            .take(64)
            .collect();
        slug.trim_end_matches('-').to_owned()
    };
    let slug = Some(clean(name)).filter(|slug| !slug.is_empty());
    let slug = slug.unwrap_or_else(|| clean(id.rsplit('.').next().unwrap_or_default()));
    match slug.chars().next() {
        None => "local.theme".to_owned(),
        Some(c) if c.is_ascii_digit() => format!("local.theme-{slug}"),
        Some(_) => format!("local.{slug}"),
    }
}

/// The id a broken manifest declares, when it has a usable one; otherwise one from the folder name.
fn declared_id(dir: &Path) -> String {
    fs::read_to_string(dir.join("app.json"))
        .ok()
        .and_then(|text| serde_json::from_str::<serde_json::Value>(&text).ok())
        .and_then(|value| value["id"].as_str().map(str::to_owned))
        .filter(|id| {
            id.contains('.')
                && id
                    .chars()
                    .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '.' || c == '-')
        })
        .unwrap_or_else(|| fallback_id(dir))
}

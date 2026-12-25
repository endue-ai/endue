//! app.save (ADR 0807): a UI app inside `local.` written into the local apps folder (the market
//! folder, `<data>/apps`) and installed at once, without a restart, so Eris can make an app with a
//! tool of the desk's own. With `temporary` it lands in the folder's `.temporary` instead: the
//! launcher leaves it out, each start installs it again while it is under a week old and deletes it
//! after. A save of the same id without `temporary` keeps it for good. Only a folder app.save may
//! replace is replaced: never a built-in, a market install or an app from another folder. Every
//! save takes back the grants the app held, since its code is new; its store stays. A new version
//! of an app it wrote keeps the one it replaces and is raised past it (`versions.rs`, #1935). What a
//! saved app may reach is the calendar, picked files and named hosts (`reach.rs`, ADR 0949); every
//! save puts its review in front of the person again at next use (`core_app_review`).

pub(crate) mod reach;
mod versions;

use std::collections::BTreeMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime};

use desk_bridge::{
    AppChange, AppKind, AppManifest, AppSaveParams, AppSaveResult, BridgeError, ErrorCode,
    Permission,
};

use crate::apps::{Landing, TEMPORARY, land_folder};
use crate::handler::{Answer, Core, error, io_error, json};
use crate::perm::Target;

/// The most text one app.save writes, in bytes.
pub(crate) const TEXT_MAX: usize = 2 << 20;
/// How long a temporary app is kept.
pub(crate) const TEMPORARY_FOR: Duration = Duration::from_secs(7 * 24 * 60 * 60);

impl Core {
    pub(crate) fn app_save(&self, caller: &str, params: AppSaveParams) -> Answer {
        let scope = Permission::AppManage(params.scope);
        self.check(caller, &scope, &Target::None)?;
        let manifest = params.manifest;
        let id = manifest.id.clone();
        if manifest.kind != AppKind::Ui || !id.starts_with("local.") {
            let why = format!("app.save takes a ui app inside local., not {id}");
            return Err(error(ErrorCode::InvalidParams, why));
        }
        if manifest.native.is_some() {
            let why = "app.save takes a page, not a native program".to_owned();
            return Err(error(ErrorCode::InvalidParams, why));
        }
        own_contributions(&manifest)
            .and_then(|()| reach::check(&manifest))
            .map_err(|why| error(ErrorCode::InvalidParams, why))?;
        let root = self.market_dir()?;
        let temporary = params.temporary == Some(true);
        let new_files = params.files.is_some();
        let (kept, short) = (root.join(&id), root.join(TEMPORARY).join(&id));
        let files = match params.files {
            Some(files) => text_files(files)?,
            // Kept for good as it is: the temporary folder's files.
            None if !temporary && short.is_dir() => files_of(&short).map_err(io_error)?,
            None => {
                let why = format!("give the files of {id}: it is no temporary app to keep");
                return Err(error(ErrorCode::InvalidParams, why));
            }
        };
        let before = self.app(&id);
        let mut replaced = None;
        if let Some(info) = &before {
            let from = self
                .registry()
                .folders()
                .into_iter()
                .find(|(i, _)| *i == id);
            let from = from.map(|(_, dir)| dir).unwrap_or_default();
            if info.built_in || (from != kept && from != short) || self.market_record(&id).is_some()
            {
                let why = format!("{id} is installed from elsewhere; save it under another id");
                return Err(error(ErrorCode::AlreadyExists, why));
            }
            if temporary && from == kept {
                let why = format!("{id} is kept for good; save it without temporary");
                return Err(error(ErrorCode::InvalidParams, why));
            }
            replaced = Some(from);
        }
        // New files are a new version: the one they replace is kept, and the version raised.
        let (manifest, copy) = match replaced.filter(|_| new_files) {
            Some(from) => self.next_version(&id, &from, manifest)?,
            None => (manifest, None),
        };
        let target = if temporary { &short } else { &kept };
        let landed = land_folder(target, &manifest, &files);
        if landed.is_err()
            && let Some(copy) = copy
        {
            // Nothing was replaced: the copy of the version still in place goes.
            let _ = fs::remove_dir_all(copy);
        }
        landed.map_err(|landing| match landing {
            Landing::Invalid(problems) => error(ErrorCode::InvalidParams, problems.join("; ")),
            Landing::Io(why) => io_error(why),
        })?;
        self.prune_versions(&id);
        if !temporary && short.exists() {
            // Kept for good now: the temporary copy goes.
            let _ = fs::remove_dir_all(&short);
        }
        // New code asks again for what the old one was given, in one review at next use.
        self.revoke_all(&id);
        self.review_reset(&id);
        let app = match before {
            None => self.install_app(target, false),
            Some(_) => {
                let info = self.registry().install(target, false);
                self.app_changed(&id, AppChange::Updated, info.revision);
                self.app_views_changed(&info);
                info
            }
        };
        json(AppSaveResult { app })
    }

    /// Install the temporary apps under a week old, and delete the older ones. The app calls it
    /// once at start, after `install_market_apps`.
    pub fn install_temporary_apps(&self) {
        let Ok(root) = self.market_dir() else { return };
        let dir = root.join(TEMPORARY);
        let now = SystemTime::now();
        for folder in crate::apps::app_dirs(&dir) {
            let made = fs::metadata(folder.join("app.json")).and_then(|m| m.modified());
            let age = made.ok().and_then(|made| now.duration_since(made).ok());
            if age.is_none_or(|age| age > TEMPORARY_FOR) {
                let (old, _) = crate::apps::declared(&folder).unwrap_or_default();
                let _ = fs::remove_dir_all(&folder);
                // Its versions go too, unless the same id is kept for good.
                if old.starts_with("local.") && !root.join(&old).exists() {
                    self.drop_versions(&old);
                }
                continue;
            }
            let (id, _) = crate::apps::declared(&folder).unwrap_or_default();
            if self.app(&id).is_none() {
                self.install_app(&folder, false);
            }
        }
        // What coding agents built beside the apps folder, which no start installs (ADR 0952).
        self.sweep_builds();
    }

    /// app.remove of an app no market installed: one inside `local.` whose folder is in the local
    /// apps folder or its `.temporary` goes with its folder. False for any other.
    pub(crate) fn remove_local(&self, id: &str) -> Result<bool, BridgeError> {
        let Some(dir) = self.local_folder_of(id) else {
            return Ok(false);
        };
        self.remove_app(id);
        fs::remove_dir_all(&dir).map_err(io_error)?;
        self.drop_versions(id);
        self.review_dropped(id);
        Ok(true)
    }

    pub(crate) fn local_folder_of(&self, id: &str) -> Option<PathBuf> {
        let root = self.market_dir().ok()?;
        let dir = self
            .registry()
            .folders()
            .into_iter()
            .find(|(i, _)| i == id)?
            .1;
        let parent = dir.parent()?;
        let here = parent == root || parent == root.join(TEMPORARY);
        (id.starts_with("local.") && here).then_some(dir)
    }
}

/// Refuse what a saved app declares beyond commands of its own (#1999, ADR 0947): each is
/// `<id>.<name>`, answered by its page alone, so it has no alias or undo (its marks are `reach`'s);
/// and it contributes nothing else the desk would act on for it, and fills no role.
fn own_contributions(manifest: &AppManifest) -> Result<(), String> {
    let id = &manifest.id;
    if manifest
        .provides
        .as_ref()
        .is_some_and(|roles| !roles.is_empty())
    {
        return Err(format!("{id} provides roles: a saved app fills none"));
    }
    let Some(given) = &manifest.contributes else {
        return Ok(());
    };
    let others = [
        ("keys", given.keys.as_ref().is_some_and(|v| !v.is_empty())),
        (
            "display",
            given.display.as_ref().is_some_and(|v| !v.is_empty()),
        ),
        ("files", given.files.as_ref().is_some_and(|v| !v.is_empty())),
        (
            "themes",
            given.themes.as_ref().is_some_and(|v| !v.is_empty()),
        ),
        (
            "settings",
            given.settings.as_ref().is_some_and(|v| !v.is_empty()),
        ),
        (
            "profiles",
            given.profiles.as_ref().is_some_and(|v| !v.is_empty()),
        ),
        (
            "paletteProviders",
            given
                .palette_providers
                .as_ref()
                .is_some_and(|v| !v.is_empty()),
        ),
        (
            "computerVerbs",
            given.computer_verbs.as_ref().is_some_and(|v| !v.is_empty()),
        ),
    ];
    if let Some((what, _)) = others.iter().find(|(_, given)| *given) {
        return Err(format!(
            "{id} contributes {what}: a saved app contributes its own commands only"
        ));
    }
    let own = format!("{id}.");
    for command in given.commands.iter().flatten() {
        let name = &command.id;
        if !name.starts_with(&own) || name.len() == own.len() {
            return Err(format!(
                "{id} declares {name}: a saved app declares only {own}* commands"
            ));
        }
        let marks = [
            ("runs", command.runs.is_some()),
            ("undo", command.undo.is_some()),
        ];
        if let Some((what, _)) = marks.iter().find(|(_, given)| *given) {
            return Err(format!(
                "{name} has {what}: a saved app's page alone answers its commands"
            ));
        }
    }
    Ok(())
}

/// Every file of `dir` but its app.json, by path with forward slashes.
pub(crate) fn files_of(dir: &Path) -> std::io::Result<BTreeMap<String, Vec<u8>>> {
    let mut out = BTreeMap::new();
    let mut folders = vec![dir.to_path_buf()];
    while let Some(folder) = folders.pop() {
        for entry in fs::read_dir(&folder)? {
            let path = entry?.path();
            if path.is_dir() {
                folders.push(path);
                continue;
            }
            let Ok(relative) = path.strip_prefix(dir) else {
                continue;
            };
            let name = relative.to_string_lossy().replace('\\', "/");
            if name != "app.json" {
                out.insert(name, fs::read(&path)?);
            }
        }
    }
    Ok(out)
}

/// The files as bytes by path, each once, none named app.json, `TEXT_MAX` bytes in all (a trial's
/// too, ADR 0958).
pub(crate) fn text_files(
    files: Vec<desk_bridge::AppSaveFile>,
) -> Result<BTreeMap<String, Vec<u8>>, BridgeError> {
    let invalid = |why: String| error(ErrorCode::InvalidParams, why);
    let mut out = BTreeMap::new();
    let mut total = 0usize;
    for file in files {
        let path = file.path.trim().to_owned();
        if path.is_empty() || Path::new(&path).is_absolute() || path.split('/').any(|p| p == "..") {
            return Err(invalid(format!("{path}: a path inside the app folder")));
        }
        if path.eq_ignore_ascii_case("app.json") {
            return Err(invalid(
                "app.json is the manifest; give it as manifest".into(),
            ));
        }
        total += file.text.len();
        if total > TEXT_MAX {
            return Err(invalid(format!(
                "the files hold more than {TEXT_MAX} bytes"
            )));
        }
        if out.insert(path.clone(), file.text.into_bytes()).is_some() {
            return Err(invalid(format!("{path} is given twice")));
        }
    }
    Ok(out)
}

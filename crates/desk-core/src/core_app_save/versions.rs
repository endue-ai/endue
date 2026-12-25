//! The versions of an app app.save wrote (#1935). A save of new files over such an app copies the
//! folder it replaces into the apps folder's hidden `.versions/<id>/<version>/` and raises the new
//! version past it: the given one when it is higher, otherwise the next patch. The last `KEPT`
//! earlier versions stay, the lowest go first; they go with the app (app.remove, the end of a
//! temporary app's week). app.source reads the files of the current version or of a kept one, with
//! their digest, which app.trial and app.export carry (ADR 0961).
//! Versions are SemVer (`apps::semver`), which also keeps a folder name inside `.versions`.

use std::fs;
use std::path::{Path, PathBuf};

use desk_bridge::{
    AppManifest, AppSaveFile, AppSourceParams, AppSourceResult, BridgeError, ErrorCode, Permission,
};

use super::files_of;
use crate::apps::semver::Version;
use crate::handler::{Answer, Core, error, io_error, json};
use crate::perm::Target;

/// The apps folder's folder of earlier versions; hidden, so the launcher and the market skip it.
pub(crate) const VERSIONS: &str = ".versions";
/// How many earlier versions of one app are kept.
pub(crate) const KEPT: usize = 10;

impl Core {
    /// The manifest of a new version of `id`, now installed from `from`: its version raised past
    /// the current one, which is copied into `.versions` first. The copy's folder when it is new,
    /// so a save that fails can take it back.
    pub(super) fn next_version(
        &self,
        id: &str,
        from: &Path,
        mut manifest: AppManifest,
    ) -> Result<(AppManifest, Option<PathBuf>), BridgeError> {
        let Some(current) = version_of(from) else {
            return Ok((manifest, None));
        };
        let given = Version::parse(&manifest.version);
        if given.as_ref().is_none_or(|given| *given <= current) {
            manifest.version = current.next_patch().to_string();
        }
        let copy = self.versions_dir(id)?.join(current.to_string());
        let new = !copy.exists();
        if !new {
            fs::remove_dir_all(&copy).map_err(io_error)?;
        }
        copy_folder(from, &copy).map_err(io_error)?;
        Ok((manifest, new.then_some(copy)))
    }

    /// Keep the last `KEPT` earlier versions of `id`.
    pub(super) fn prune_versions(&self, id: &str) {
        let Ok(dir) = self.versions_dir(id) else {
            return;
        };
        for old in kept(&dir).into_iter().skip(KEPT) {
            let _ = fs::remove_dir_all(dir.join(old.to_string()));
        }
    }

    /// The app is gone: its earlier versions go too.
    pub(crate) fn drop_versions(&self, id: &str) {
        if let Ok(dir) = self.versions_dir(id) {
            let _ = fs::remove_dir_all(dir);
        }
    }

    /// app.source: the files of an app app.save wrote, at its current version or a kept one.
    pub(crate) fn app_source(&self, caller: &str, params: AppSourceParams) -> Answer {
        let scope = Permission::AppManage(params.scope);
        self.check(caller, &scope, &Target::None)?;
        let id = params.app;
        let Some(info) = self.app(&id) else {
            return Err(error(ErrorCode::NotFound, format!("no app {id}")));
        };
        let saved = self.local_folder_of(&id);
        let Some(dir) = saved.filter(|_| !info.built_in && self.market_record(&id).is_none())
        else {
            let why = format!("app.source reads an app app.save wrote; {id} is not one");
            return Err(error(ErrorCode::InvalidParams, why));
        };
        let asked = match params.version {
            None => None,
            Some(text) => Some(Version::parse(&text).ok_or_else(|| {
                let why = format!("{text} is not a version (SemVer, such as 0.1.2)");
                error(ErrorCode::InvalidParams, why)
            })?),
        };
        let versions = kept(&self.versions_dir(&id)?);
        let folder = match asked {
            Some(asked) if version_of(&dir).is_none_or(|current| current != asked) => {
                let Some(found) = versions.iter().find(|kept| **kept == asked) else {
                    let list: Vec<String> = versions.iter().map(Version::to_string).collect();
                    let why = format!(
                        "{id} keeps no version {asked}; it keeps [{}]",
                        list.join(", ")
                    );
                    return Err(error(ErrorCode::NotFound, why));
                };
                self.versions_dir(&id)?.join(found.to_string())
            }
            _ => dir,
        };
        let manifest = fs::read_to_string(folder.join("app.json")).map_err(io_error)?;
        let files = files_of(&folder).map_err(io_error)?;
        let digest = crate::core_app_export::digest(manifest.as_bytes(), &files);
        let manifest: AppManifest = serde_json::from_str(&manifest)
            .map_err(|e| error(ErrorCode::Internal, format!("{id}'s app.json: {e}")))?;
        let files = files.into_iter().map(|(path, bytes)| AppSaveFile {
            path,
            text: String::from_utf8_lossy(&bytes).into_owned(),
        });
        json(AppSourceResult {
            app: id,
            version: manifest.version.clone(),
            manifest,
            files: files.collect(),
            versions: versions.iter().take(KEPT).map(Version::to_string).collect(),
            digest,
        })
    }

    /// `.versions/<id>`, for an id that is one folder name.
    fn versions_dir(&self, id: &str) -> Result<PathBuf, BridgeError> {
        let one_name =
            !id.is_empty() && !id.contains(['/', '\\']) && !id.split('.').any(str::is_empty);
        if !one_name {
            let why = format!("{id} is not an app id");
            return Err(error(ErrorCode::InvalidParams, why));
        }
        Ok(self.market_dir()?.join(VERSIONS).join(id))
    }
}

/// The version `dir`'s app.json declares, when it is SemVer.
fn version_of(dir: &Path) -> Option<Version> {
    let text = fs::read_to_string(dir.join("app.json")).ok()?;
    let value: serde_json::Value = serde_json::from_str(&text).ok()?;
    Version::parse(value["version"].as_str()?)
}

/// The versions kept in `dir`, the highest first: every folder named as one, with an app.json.
fn kept(dir: &Path) -> Vec<Version> {
    let Ok(entries) = fs::read_dir(dir) else {
        return Vec::new();
    };
    let mut versions: Vec<Version> = entries
        .flatten()
        .filter(|entry| entry.path().join("app.json").is_file())
        .filter_map(|entry| Version::parse(entry.file_name().to_str()?))
        .collect();
    versions.sort_by(|a, b| b.cmp(a));
    versions
}

/// Copy the folder `from` to `to`, with its subfolders.
fn copy_folder(from: &Path, to: &Path) -> std::io::Result<()> {
    fs::create_dir_all(to)?;
    for entry in fs::read_dir(from)? {
        let entry = entry?;
        let target = to.join(entry.file_name());
        if entry.file_type()?.is_dir() {
            copy_folder(&entry.path(), &target)?;
        } else {
            fs::copy(entry.path(), target)?;
        }
    }
    Ok(())
}

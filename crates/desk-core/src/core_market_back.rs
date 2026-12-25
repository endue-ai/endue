//! Going back after a bad update of a market app (ADR 0912). An update keeps the version it
//! replaces, one per app, in the market folder's hidden `.previous/`: its folder as it landed and
//! its record. Never an official app's (the release list says which version a desk runs), a version
//! its market withdrew, or a folder that changed since it landed. app.go_back puts it back with the
//! permissions it was given, and the version gone back from is not offered again until its market
//! lists another. The kept version goes with the app, and when its market withdraws it.

use std::collections::BTreeMap;
use std::fs;
use std::path::{Path, PathBuf};

use desk_bridge::{AppGoBackParams, AppGoBackResult, AppManifest, ErrorCode};

use crate::apps::{Landing, land_folder};
use crate::core_market::{folder_hash, resolve};
use crate::handler::{Answer, Core, error, io_error, json as answer};
use crate::market_sign::Withdrawn;
use crate::marketplace::Record;

/// Where the kept versions live in the market folder: hidden, so the app scan never reads one.
const PREVIOUS: &str = ".previous";

impl Core {
    /// Land `files` as `id` at `target`, keeping the version it replaces when that may be gone back
    /// to: put in place only once the new version landed, and dropped when it does not land.
    pub(crate) fn land_keeping_previous(
        &self,
        id: &str,
        target: &Path,
        manifest: &AppManifest,
        files: &BTreeMap<String, Vec<u8>>,
    ) -> Result<(), desk_bridge::BridgeError> {
        let staged = self.stage_previous(id, target, &manifest.version);
        let landed = land_folder(target, manifest, files).map_err(|landing| match landing {
            Landing::Invalid(problems) => error(ErrorCode::InvalidParams, problems.join("; ")),
            Landing::Io(why) => io_error(why),
        });
        match (landed, staged) {
            (Ok(()), Some((record, staging))) => {
                self.keep_previous(id, &record, &staging);
                Ok(())
            }
            (landed, staged) => {
                if let Some((_, staging)) = staged {
                    let _ = fs::remove_dir_all(staging);
                }
                landed
            }
        }
    }

    /// A copy of the version of `id` installed now, when an update to `version` should keep it:
    /// a market's, not official, not withdrawn, another version, its folder as it landed.
    fn stage_previous(&self, id: &str, target: &Path, version: &str) -> Option<(Record, PathBuf)> {
        let record = self.market_record(id)?;
        let keeps = record.official.is_none()
            && record.withdrawn.is_none()
            && record.version != version
            && target.join("app.json").is_file()
            && record.folder.as_deref() == Some(folder_hash(target, None).as_str());
        if !keeps {
            return None;
        }
        // Made only when a version is kept: a desk that never updated has no such folder.
        let dir = self.previous_dir()?;
        fs::create_dir_all(&dir).ok()?;
        let staging = dir.join(format!(".{id}.staging"));
        let _ = fs::remove_dir_all(&staging);
        match copy_folder(target, &staging) {
            Ok(()) => Some((record, staging)),
            Err(_) => {
                let _ = fs::remove_dir_all(&staging);
                None
            }
        }
    }

    /// Put a staged copy in place as the one version of `id` kept, with its record.
    fn keep_previous(&self, id: &str, record: &Record, staging: &Path) {
        let Some(dir) = self.previous_dir() else {
            return;
        };
        self.drop_previous(id);
        let mut kept = record.clone();
        kept.back_from = None;
        let written = serde_json::to_vec_pretty(&kept)
            .map_err(std::io::Error::other)
            .and_then(|text| fs::write(dir.join(format!("{id}.json")), text))
            .and_then(|()| fs::rename(staging, dir.join(id)));
        if written.is_err() {
            let _ = fs::remove_dir_all(staging);
            self.drop_previous(id);
        }
    }

    /// The version of `id` kept to go back to, with its folder.
    fn previous(&self, id: &str) -> Option<(Record, PathBuf)> {
        let dir = self.previous_dir()?;
        let folder = dir.join(id);
        let text = fs::read(dir.join(format!("{id}.json"))).ok()?;
        let record: Record = serde_json::from_slice(&text).ok()?;
        folder
            .join("app.json")
            .is_file()
            .then_some((record, folder))
    }

    /// The version a listing offers to go back to (`MarketListing.previous`).
    pub(crate) fn previous_version(&self, id: &str) -> Option<String> {
        let (record, _) = self.previous(id)?;
        (record.official.is_none() && record.withdrawn.is_none()).then_some(record.version)
    }

    /// Forget the version of `id` kept, if any.
    pub(crate) fn drop_previous(&self, id: &str) {
        let Some(dir) = self.previous_dir() else {
            return;
        };
        let _ = fs::remove_dir_all(dir.join(id));
        let _ = fs::remove_file(dir.join(format!("{id}.json")));
    }

    /// Drop the kept versions from `market` whose bundle its withdrawn list names.
    pub(crate) fn drop_withdrawn_previous(&self, market: &str, withdrawn: &Withdrawn) {
        let Some(dir) = self.previous_dir() else {
            return;
        };
        for entry in fs::read_dir(dir).into_iter().flatten().flatten() {
            let name = entry.file_name().to_string_lossy().into_owned();
            let Some(id) = name.strip_suffix(".json") else {
                continue;
            };
            let text = fs::read(entry.path()).ok();
            let record = text.and_then(|t| serde_json::from_slice::<Record>(&t).ok());
            if record.is_some_and(|r| r.market == market && withdrawn.find(&r.sha256).is_some()) {
                self.drop_previous(id);
            }
        }
    }

    pub(crate) fn app_go_back(&self, caller: &str, params: AppGoBackParams) -> Answer {
        self.check_market(caller, params.scope)?;
        let id = params.app;
        let not_found = |why: String| error(ErrorCode::NotFound, why);
        let denied = |why: String| error(ErrorCode::PermissionDenied, why);
        let Some(installed) = self.market_record(&id).filter(|_| self.app(&id).is_some()) else {
            return Err(not_found(format!("{id} was not installed from a market")));
        };
        if installed.official.is_some() {
            let why =
                format!("{id} is an official app: it runs the version the desk's release names");
            return Err(denied(why));
        }
        let Some((mut kept, folder)) = self.previous(&id) else {
            return Err(not_found(format!("no earlier version of {id} is kept")));
        };
        // Never a version its market withdrew: its list is read again now.
        let withdrawn = self.withdrawn_list(&kept.market);
        if kept.withdrawn.is_some() || withdrawn.is_some_and(|w| w.find(&kept.sha256).is_some()) {
            self.drop_previous(&id);
            let why = format!("{id} {} was withdrawn by its market", kept.version);
            return Err(denied(why));
        }
        if kept.folder.as_deref() != Some(folder_hash(&folder, None).as_str()) {
            self.drop_previous(&id);
            let why = format!("the kept {id} {} changed since it was kept", kept.version);
            return Err(error(ErrorCode::InvalidParams, why));
        }
        let target = self.market_dir()?.join(&id);
        put_back(&folder, &target).map_err(io_error)?;
        let (from, to) = (installed.version.clone(), kept.version.clone());
        kept.back_from = Some(from.clone());
        // How it is updated stays as last chosen (ADR 0914).
        kept.updates = installed.updates;
        (kept.at, kept.why) = (
            Some(self.unix_now()),
            Some(desk_bridge::AppInstallWhy::Back),
        );
        self.keep_record(&id, &kept)?;
        self.drop_previous(&id);
        self.revoke_all(&id);
        let mut app = self.install_app_again(&target);
        if installed.withdrawn.is_some() {
            // The version its market withdrew is gone: the one put back may run (ADR 0836).
            app = self.registry().set_enabled(&id, true).unwrap_or(app);
            self.app_changed(&id, desk_bridge::AppChange::Enabled, app.revision);
        }
        self.grant_pack(&id, &kept.permissions);
        self.grant_installed(&id, kept.permissions.clone());
        answer(AppGoBackResult { app, from, to })
    }

    /// A signed market's withdrawn list as it stands now (or as last served), when `market` is one.
    fn withdrawn_list(&self, market: &str) -> Option<Withdrawn> {
        let signed = self.signed_market(market)?;
        self.read_withdrawn_list(&resolve(market, "withdrawn.json"), &signed)
    }

    fn previous_dir(&self) -> Option<PathBuf> {
        Some(self.market.dir.as_ref()?.join(PREVIOUS))
    }
}

/// Put the kept `folder` in place of `target`: the one installed goes only once it is.
fn put_back(folder: &Path, target: &Path) -> std::io::Result<()> {
    let name = target.file_name().unwrap_or_default().to_string_lossy();
    let aside = target.with_file_name(format!(".back-{name}-{}", std::process::id()));
    let had = target.exists();
    if had {
        fs::rename(target, &aside)?;
    }
    if let Err(why) = fs::rename(folder, target) {
        if had {
            let _ = fs::rename(&aside, target);
        }
        return Err(why);
    }
    if had {
        let _ = fs::remove_dir_all(&aside);
    }
    Ok(())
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

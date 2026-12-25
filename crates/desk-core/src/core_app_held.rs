//! A removal that can be undone (ADR 0929). `app.remove` with `keep` takes a market or official
//! app out of the desk at once (it unloads, leaves app.list, its grants are taken back and its
//! connectors' items leave the index) and moves its folder and record to
//! `<market>/.market/removed/<id>/`, beside `held.json`: when, until when, whether it was on and
//! the lasting grants the person made. What it kept about the person (its store with its
//! connectors' instances, secrets, database passwords and SSH hosts) waits untouched where it is,
//! as do its kept bundles and go-back copy.
//! `app.restore` puts it back within seven days as the start loads a market folder, on or off as
//! it was, with those grants; its connectors sync again from the start. When the seven days end
//! (checked at every market.list, which runs at start and every four hours) or another install of
//! its id comes first, the kept copy and that data go for good.

use std::fs;
use std::path::{Path, PathBuf};

use desk_bridge::{
    AppChange, AppInfo, AppKept, AppRemoveResult, AppRestoreParams, AppRestoreResult, BridgeError,
    ErrorCode, GrantDuration, Permission,
};
use serde::{Deserialize, Serialize};

use crate::handler::{Answer, Core, error, io_error, json as answer};
use crate::marketplace::RECORDS;
use crate::time::rfc3339;

/// The folder under the market's records that holds removed apps.
const HELD: &str = "removed";
/// How long a removed app waits: seven days.
const KEPT_FOR: u64 = 7 * 24 * 60 * 60;
/// The store keys of a wasm connector instance's cursor: dropped so a put-back app syncs anew.
const CURSORS: &str = "desk.connector/cursor/";

/// What `held.json` says of a removed app.
#[derive(Serialize, Deserialize)]
struct Held {
    at: u64,
    until: u64,
    enabled: bool,
    #[serde(default)]
    always: Vec<Permission>,
}

impl Core {
    /// `app.remove` with `keep`: see the module.
    pub(crate) fn remove_kept(&self, id: &str) -> Answer {
        let Some(info) = self.registry().get(id) else {
            return Err(error(ErrorCode::NotFound, format!("no app {id}")));
        };
        let pack = info.manifest.as_ref().map(|m| m.kind) == Some(desk_bridge::AppKind::Pack);
        if self.market_record(id).is_none() || pack {
            let why = format!(
                "{id} cannot be kept to put back: only an app a market or the desk's release list \
                 installed, not a pack"
            );
            return Err(error(ErrorCode::InvalidParams, why));
        }
        let market = self.market_dir()?;
        let held = self.held_dir(id)?;
        // An older kept copy of the same id goes first.
        self.forget_held(id);
        let grants = self.permissions().grants(id);
        let always = grants
            .iter()
            .filter(|g| g.duration == GrantDuration::Always);
        let at = self.unix_now();
        let kept = Held {
            at,
            until: at + KEPT_FOR,
            enabled: info.enabled,
            always: always.map(|g| g.permission.clone()).collect(),
        };
        fs::create_dir_all(&held).map_err(io_error)?;
        let text = serde_json::to_vec_pretty(&kept).map_err(|e| internal(&e))?;
        fs::write(held.join("held.json"), text).map_err(io_error)?;
        fs::rename(self.record_file(&market, id), held.join("record.json")).map_err(io_error)?;
        // Its kept bundles (the official check reads them again) and go-back copy wait too.
        self.take_out(id, false);
        self.forget_store_keys(id, CURSORS);
        let folder = market.join(id);
        if folder.exists() {
            fs::rename(&folder, held.join("app")).map_err(io_error)?;
        }
        let count = |n: usize| u64::try_from(n).unwrap_or(u64::MAX);
        let kept = AppKept {
            until: rfc3339(kept.until),
            grants: count(grants.len()),
            keys: count(self.store_keys(id).len()),
        };
        answer(AppRemoveResult { kept: Some(kept) })
    }

    pub(crate) fn app_restore(&self, caller: &str, params: AppRestoreParams) -> Answer {
        self.check_market(caller, params.scope)?;
        let id = params.app;
        self.forget_expired_held();
        let held = self.held_dir(&id)?;
        let not_kept = || error(ErrorCode::NotFound, format!("{id} is not kept to put back"));
        let text = fs::read(held.join("held.json")).map_err(|_| not_kept())?;
        let kept: Held = serde_json::from_slice(&text).map_err(|_| not_kept())?;
        if self.registry().get(&id).is_some() {
            let why = format!("{id} is installed; remove it before putting the kept copy back");
            return Err(error(ErrorCode::AlreadyExists, why));
        }
        let market = self.market_dir()?;
        let (folder, record) = (market.join(&id), self.record_file(&market, &id));
        fs::rename(held.join("record.json"), &record).map_err(io_error)?;
        fs::rename(held.join("app"), &folder).map_err(io_error)?;
        let _ = fs::remove_dir_all(&held);
        let loaded = {
            let _hold = self.hold_lock();
            self.load_market_folder(&folder)
        };
        self.write_lock();
        loaded.map_err(|why| error(ErrorCode::Internal, why))?;
        for permission in kept.always {
            self.grant_for(&id, permission, GrantDuration::Always);
        }
        if !kept.enabled {
            self.turn_off_app(&id);
        }
        let app = self.registry().get(&id).ok_or_else(not_kept)?;
        answer(AppRestoreResult { app })
    }

    /// Load market folder `folder` as the start does: an official app only as its release signed it
    /// (ADR 0861), never one in a built-in's place or under the desk's own names (ADR 0843), nor a
    /// signed install whose folder changed since it landed (ADR 0836); a market app with the
    /// grants its record accepted. Why it was not loaded, otherwise.
    pub(crate) fn load_market_folder(&self, folder: &Path) -> Result<(), String> {
        let (id, _) = crate::apps::declared(folder).unwrap_or_default();
        if self.start_official(&id, folder) {
            return match self.registry().get(&id) {
                Some(_) => Ok(()),
                None => Err(format!("{id} is not installed: Settings › Market says why")),
            };
        }
        if let Some(why) = self.kept_from_market_folder(&id) {
            return Err(format!("{id} is not installed: {why}"));
        }
        if let Err(why) = self.landed_as_recorded(&id, folder) {
            return Err(format!("{id} is not installed: {why}"));
        }
        let info = self.install_app(folder, false);
        let granted = self.market_record(&info.id).map(|r| r.permissions);
        let granted = granted.unwrap_or_default();
        self.grant_pack(&info.id, &granted);
        self.grant_installed(&info.id, granted);
        Ok(())
    }

    /// A kept copy of `id` goes for good, with the data its app kept about the person.
    pub(crate) fn forget_held(&self, id: &str) {
        let Ok(held) = self.held_dir(id) else {
            return;
        };
        if held.exists() && self.registry().get(id).is_none() {
            self.forget_app_data(id);
            self.drop_bundles(id, None);
            self.drop_previous(id);
        }
        if held.exists()
            && let Err(why) = fs::remove_dir_all(&held)
        {
            eprintln!("desk: the kept copy of {id} stayed: {why}");
        }
    }

    /// Every kept copy whose seven days ended goes for good.
    pub(crate) fn forget_expired_held(&self) {
        let Some(root) = self.held_root() else {
            return;
        };
        let now = self.unix_now();
        for entry in fs::read_dir(&root).into_iter().flatten().flatten() {
            let id = entry.file_name().to_string_lossy().into_owned();
            let text = fs::read(entry.path().join("held.json")).unwrap_or_default();
            let held: Option<Held> = serde_json::from_slice(&text).ok();
            if held.is_none_or(|held| held.until <= now) {
                self.forget_held(&id);
            }
        }
    }

    /// The apps removed with keep whose seven days have not ended: id, when, and until when.
    pub(crate) fn held_apps(&self) -> Vec<(String, u64, u64)> {
        let Some(root) = self.held_root() else {
            return Vec::new();
        };
        let now = self.unix_now();
        let mut held = Vec::new();
        for entry in fs::read_dir(&root).into_iter().flatten().flatten() {
            let id = entry.file_name().to_string_lossy().into_owned();
            let text = fs::read(entry.path().join("held.json")).unwrap_or_default();
            let kept: Option<Held> = serde_json::from_slice(&text).ok();
            if let Some(kept) = kept.filter(|kept| kept.until > now)
                && crate::core_lost::app_id(&id)
            {
                held.push((id, kept.at, kept.until));
            }
        }
        held
    }

    /// The items of app `id`'s wasm connectors leave the index; their instances stay.
    pub(crate) fn forget_wasm_items(&self, id: &str) {
        let Some(host) = self.connector_host() else {
            return;
        };
        let Ok(index) = self.index() else {
            return;
        };
        for listed in host.instances(id).unwrap_or_default() {
            let source = crate::core_http::source(id, &listed.instance);
            if let Err(why) = index.clear(&source) {
                eprintln!(
                    "desk: the index kept {id}/{}'s items: {}",
                    listed.instance, why.message
                );
            }
        }
    }

    fn held_root(&self) -> Option<PathBuf> {
        Some(self.market.dir.as_ref()?.join(RECORDS).join(HELD))
    }

    fn held_dir(&self, id: &str) -> Result<PathBuf, BridgeError> {
        let root = self.held_root();
        let root = root.ok_or_else(|| error(ErrorCode::Unsupported, "no market folder".into()))?;
        // An id is one plain folder name: nothing that leaves the folder.
        if id.is_empty() || id.starts_with('.') || id.contains(['/', '\\']) {
            return Err(error(ErrorCode::InvalidParams, format!("no app {id}")));
        }
        Ok(root.join(id))
    }

    /// The put-back app was off when it was removed: off again, as app.set_enabled turns it off.
    fn turn_off_app(&self, id: &str) {
        let info: Option<AppInfo> = self.registry().set_enabled(id, false);
        let Some(info) = info else {
            return;
        };
        self.unloaded(id);
        self.app_changed(id, AppChange::Disabled, info.revision);
        self.app_views_changed(&info);
        self.connector_toggled(id);
    }
}

fn internal(e: &dyn std::fmt::Display) -> BridgeError {
    error(ErrorCode::Internal, e.to_string())
}

//! The market for every kind on the core's side (ADR 0107): market.list over the indexes
//! `desk.market.indexes` lists and the theme markets, app.install and app.remove under
//! app:manage. A view or app bundle lands in the market folder with a record beside it (the
//! market, the URL, the version, the sha256 and the permissions granted), which apps.lock reads as
//! `url:` and the next start grants again. Themes and design systems go through theme.import. Code
//! installs only from the endue index. app.remove takes a `local.` app of the folder too (ADR 0807).

use std::fs;
use std::path::{Path, PathBuf};

use desk_bridge::{
    AppInstallParams, AppInstallResult, AppManagePermission, AppRemoveParams, AppRemoveResult,
    BridgeError, ErrorCode, MarketEntry, MarketKind, MarketListParams, MarketListResult,
    MarketProblem, ThemeImportParams,
};
use serde_json::Value;

use crate::apps::{Landing, land_folder};
use crate::core_market::{https_host, resolve};
use crate::handler::{Answer, Core, error, io_error, json as answer};
use crate::marketplace::{
    ENDUE_MARKET, RECORDS, Record, describe, kind_of, missing, read_bundle, read_index,
    theme_entry, verified,
};
use crate::perm::Target;

/// Where market installs land, the endue index's URL prefix, the signed app markets and the app
/// market a development build lists (ADR 0836).
pub(crate) struct Market {
    pub(crate) dir: Option<PathBuf>,
    pub(crate) endue: String,
    pub(crate) signed: Vec<crate::market_sign::SignedMarket>,
    pub(crate) app_market: Option<String>,
}

impl Default for Market {
    fn default() -> Self {
        Self {
            dir: None,
            endue: ENDUE_MARKET.to_owned(),
            signed: crate::market_sign::shipped(),
            app_market: None,
        }
    }
}

/// One entry found in a market, with the index it came from. `signed` when that index passed a
/// signed market's check (ADR 0836); `verified` when it did, or is the endue index.
pub(crate) struct Found {
    pub(crate) market: String,
    pub(crate) entry: MarketEntry,
    pub(crate) verified: bool,
    pub(crate) signed: bool,
}

impl Core {
    /// Land market installs in `dir` (`<data>/apps` in the app).
    pub fn with_market_dir(mut self, dir: PathBuf) -> Self {
        self.market.dir = Some(dir);
        self
    }

    /// The endue index's URL prefix: code installs only from an index under it (tests point it at
    /// their own).
    pub fn with_endue_market(mut self, prefix: &str) -> Self {
        self.market.endue = prefix.to_owned();
        self
    }

    /// Install every app the market folder holds, granting each the permissions its record
    /// says it was granted. The app calls it once at start, after the built-in apps.
    pub fn install_market_apps(&self) {
        let Some(dir) = self.market.dir.clone() else {
            return;
        };
        let _hold = self.hold_lock();
        for folder in crate::apps::app_dirs(&dir) {
            // A market folder never takes a built-in's place, nor its grants.
            let (id, _) = crate::apps::declared(&folder).unwrap_or_default();
            if self.app(&id).is_some_and(|p| p.built_in) {
                eprintln!(
                    "endue Desk: {} is built in; its market copy is not installed",
                    id
                );
                continue;
            }
            // A signed install whose folder changed since it landed is not loaded (ADR 0836).
            if let Err(why) = self.landed_as_recorded(&id, &folder) {
                eprintln!("endue Desk: {id} is not installed: {why}");
                continue;
            }
            let info = self.install_app(&folder, false);
            let granted = self.market_record(&info.id).map(|r| r.permissions);
            let granted = granted.unwrap_or_default();
            self.grant_pack(&info.id, &granted);
            self.grant_installed(&info.id, granted);
        }
    }

    pub(crate) fn market_list(&self, caller: &str, params: MarketListParams) -> Answer {
        self.check_market(caller, params.scope)?;
        let (found, problems) = self.market_entries();
        let entries = found.into_iter().map(|f| self.market_listing(f)).collect();
        answer(MarketListResult { entries, problems })
    }

    pub(crate) fn app_install(&self, caller: &str, params: AppInstallParams) -> Answer {
        self.check_market(caller, params.scope)?;
        let found = self.find(&params.id, params.market.as_deref())?;
        let (entry, market) = (&found.entry, found.market.clone());
        if matches!(entry.kind, MarketKind::Theme | MarketKind::DesignSystem) {
            let import = ThemeImportParams {
                bundle: None,
                path: None,
                url: Some(entry.url.clone()),
                sha256: Some(entry.sha256.clone()),
                market: Some(market),
                scope: desk_bridge::ThemeManagePermission {
                    permission: Default::default(),
                },
            };
            let landed = self.import_theme(import)?;
            return answer(AppInstallResult {
                app: serde_json::from_value(landed["app"].clone()).map_err(internal)?,
            });
        }
        if entry.kind == MarketKind::App && !found.verified {
            let why = format!(
                "{} comes from {}, which is not verified: code installs only from the endue index",
                entry.id, found.market
            );
            return Err(error(ErrorCode::PermissionDenied, why));
        }
        let asked = entry.permissions.clone().unwrap_or_default();
        let unaccepted = missing(&asked, &params.accept);
        if !unaccepted.is_empty() {
            let named: Vec<String> = unaccepted.iter().map(describe).collect();
            let why = format!(
                "{} asks {} that was not accepted",
                entry.id,
                named.join(", ")
            );
            return Err(error(ErrorCode::PermissionDenied, why));
        }
        let dir = self.market_dir()?;
        let bytes = self.download(&entry.url, Some(&entry.sha256))?;
        if bytes.len() as u64 != entry.size {
            let why = format!(
                "{}: {} bytes, its market says {}",
                entry.url,
                bytes.len(),
                entry.size
            );
            return Err(error(ErrorCode::InvalidParams, why));
        }
        let (bundle, files) =
            read_bundle(&bytes).map_err(|why| error(ErrorCode::InvalidParams, why))?;
        let manifest = &bundle.manifest;
        let mut ids = vec![entry.id.clone()];
        if manifest.kind == desk_bridge::AppKind::Pack {
            let nested = crate::core_packs::nested_manifests(&files)?;
            crate::core_packs::check_nested_code(
                &entry.id,
                &found.market,
                found.verified,
                &nested,
            )?;
            ids.extend(nested.iter().map(|m| m.id.clone()));
        }
        // No id the desk holds already from elsewhere: a built-in's, another app's, or one of the
        // desk's own names from a market that is not endue's (ADR 0433).
        // A signed market (ADR 0836) is no endue index: it takes none of the desk's own names.
        let own_names = found.verified && !found.signed;
        for id in &ids {
            self.id_free_for_market(id, &dir.join(&entry.id), own_names)?;
        }
        let same = manifest.id == entry.id && manifest.version == entry.version;
        if !same || kind_of(manifest.kind) != entry.kind {
            let why = format!(
                "the bundle at {} is {} {} ({:?}), not the {} {} its market lists",
                entry.url, manifest.id, manifest.version, manifest.kind, entry.id, entry.version
            );
            return Err(error(ErrorCode::InvalidParams, why));
        }
        let target = dir.join(&entry.id);
        let was_withdrawn = self.withdrawn_reason(&entry.id).is_some();
        land_folder(&target, manifest, &files).map_err(|landing| match landing {
            Landing::Invalid(problems) => error(ErrorCode::InvalidParams, problems.join("; ")),
            Landing::Io(why) => io_error(why),
        })?;
        let record = Record {
            market: found.market.clone(),
            url: entry.url.clone(),
            version: entry.version.clone(),
            sha256: entry.sha256.clone(),
            permissions: asked.clone(),
            folder: Some(crate::core_market::folder_hash(&target, None)),
            withdrawn: None,
        };
        self.keep_record(&entry.id, &record)?;
        self.revoke_all(&entry.id);
        let mut app = self.install_app(&target, false);
        if was_withdrawn {
            // Another version replaces the one its market withdrew: it may run again (ADR 0836).
            app = self.registry().set_enabled(&entry.id, true).unwrap_or(app);
            self.app_changed(&entry.id, desk_bridge::AppChange::Enabled, app.revision);
        }
        self.grant_pack(&entry.id, &asked);
        self.grant_installed(&entry.id, asked);
        answer(AppInstallResult { app })
    }

    pub(crate) fn app_remove(&self, caller: &str, params: AppRemoveParams) -> Answer {
        self.check_market(caller, params.scope)?;
        let id = params.app;
        if self.market_record(&id).is_none() {
            // One app.save wrote (or a person copied in) goes with its folder (ADR 0807).
            if self.remove_local(&id)? {
                return answer(AppRemoveResult {});
            }
            if self.app(&id).is_some() {
                let why = format!("{id} was not installed from a market");
                return Err(error(ErrorCode::InvalidParams, why));
            }
            return Err(error(ErrorCode::NotFound, format!("no app {id}")));
        }
        let dir = self.market_dir()?;
        let _ = fs::remove_file(self.record_file(&dir, &id));
        // Takes back its grants and its nested apps' too.
        self.remove_app(&id);
        let folder = dir.join(&id);
        if folder.exists() {
            fs::remove_dir_all(&folder).map_err(io_error)?;
        }
        answer(AppRemoveResult {})
    }

    /// `url:<bundle URL>` for apps.lock when the market installed `id`.
    pub(crate) fn market_source(&self, id: &str) -> Option<String> {
        self.market_record(id)
            .map(|record| format!("url:{}", record.url))
    }

    /// Every entry of the markets in force, each id once (the first market wins), and the markets
    /// that could not be read. Market indexes first, then the theme markets.
    fn market_entries(&self) -> (Vec<Found>, Vec<MarketProblem>) {
        let (mut found, mut problems) = (Vec::<Found>::new(), Vec::new());
        let push = |market: &str, entry: MarketEntry, found: &mut Vec<Found>| {
            if found.iter().any(|f| f.entry.id == entry.id) {
                return;
            }
            let signed = self.signed_market(market).is_some();
            let verified = signed || verified(market, &self.market.endue);
            found.push(Found {
                market: market.to_owned(),
                entry,
                verified,
                signed,
            });
        };
        for market in self.market_indexes() {
            let read = match (https_host(&market), self.signed_market(&market)) {
                (None, _) => Err(format!("{market} is not an https URL")),
                // A signed market's index is read only as its signature allows (ADR 0836).
                (Some(_), Some(signed)) => self.read_signed_index(&market, &signed),
                (Some(_), None) => self
                    .get(&market)
                    .and_then(|bytes| read_index(&bytes))
                    .map(|index| (index, Vec::new())),
            };
            match read {
                Ok((index, notes)) => {
                    for mut entry in index.entries {
                        entry.url = resolve(&market, &entry.url);
                        push(&market, entry, &mut found);
                    }
                    for message in notes {
                        let market = market.clone();
                        problems.push(MarketProblem { market, message });
                    }
                }
                Err(message) => problems.push(MarketProblem { market, message }),
            }
        }
        for market in self.markets() {
            match self.read_index(&market) {
                Ok(index) => {
                    for mut theme in index.themes {
                        theme.url = resolve(&market, &theme.url);
                        push(&market, theme_entry(theme), &mut found);
                    }
                }
                Err(message) => problems.push(MarketProblem { market, message }),
            }
        }
        (found, problems)
    }

    fn find(&self, id: &str, market: Option<&str>) -> Result<Found, BridgeError> {
        let (found, problems) = self.market_entries();
        let mut candidates = found.into_iter().filter(|f| f.entry.id == id);
        let hit = match market {
            Some(market) => candidates.find(|f| f.market == market),
            None => candidates.next(),
        };
        hit.ok_or_else(|| {
            let unread: Vec<String> = problems.into_iter().map(|p| p.market).collect();
            let more = if unread.is_empty() {
                String::new()
            } else {
                format!(" ({} could not be read)", unread.join(", "))
            };
            error(
                ErrorCode::NotFound,
                format!("no market in force lists {id}{more}"),
            )
        })
    }

    /// The indexes `desk.market.indexes` lists: the runtime's, else the `desk.market` manifest's.
    fn market_indexes(&self) -> Vec<String> {
        let value = self.setting_in_force("desk", "market.indexes");
        let value = value.or_else(|| self.setting_in_force("desk.market", "indexes"));
        let mut urls: Vec<String> = Vec::new();
        for url in value
            .as_ref()
            .and_then(Value::as_array)
            .into_iter()
            .flatten()
        {
            if let Some(url) = url
                .as_str()
                .filter(|u| !urls.iter().any(|known| known == u))
            {
                urls.push(url.to_owned());
            }
        }
        // The app market a development build lists (ADR 0836), after the person's own.
        if let Some(app_market) = self.market.app_market.clone()
            && !urls.contains(&app_market)
        {
            urls.push(app_market);
        }
        urls
    }

    pub(crate) fn market_record(&self, id: &str) -> Option<Record> {
        let dir = self.market.dir.as_ref()?;
        let text = fs::read(self.record_file(dir, id)).ok()?;
        serde_json::from_slice(&text).ok()
    }

    fn keep_record(&self, id: &str, record: &Record) -> Result<(), BridgeError> {
        let dir = self.market_dir()?;
        let path = self.record_file(&dir, id);
        fs::create_dir_all(path.parent().unwrap_or(&dir)).map_err(io_error)?;
        let text = serde_json::to_vec_pretty(record).map_err(internal)?;
        fs::write(path, text).map_err(io_error)
    }

    fn record_file(&self, dir: &Path, id: &str) -> PathBuf {
        dir.join(RECORDS).join(format!("{id}.json"))
    }

    pub(crate) fn market_dir(&self) -> Result<PathBuf, BridgeError> {
        let dir = self.market.dir.clone();
        dir.ok_or_else(|| {
            error(
                ErrorCode::Unsupported,
                "this desk has no market folder".into(),
            )
        })
    }

    /// Take back every grant `caller` holds, session and `always` (the grant file loses the latter).
    pub(crate) fn revoke_all(&self, caller: &str) {
        let mut permissions = self.permissions();
        let ids: Vec<String> = permissions
            .list()
            .into_iter()
            .filter(|g| g.caller == caller)
            .map(|g| g.grant.grant_id)
            .collect();
        for id in ids {
            permissions.revoke(caller, &id);
        }
    }

    fn check_market(&self, caller: &str, scope: AppManagePermission) -> Result<(), BridgeError> {
        self.check(
            caller,
            &desk_bridge::Permission::AppManage(scope),
            &Target::None,
        )
    }
}

fn internal(e: impl std::fmt::Display) -> BridgeError {
    error(ErrorCode::Internal, e.to_string())
}

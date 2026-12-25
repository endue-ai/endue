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
    BridgeError, ErrorCode, MarketEntry, MarketKind, MarketProblem, MarketSigner,
    ThemeImportParams,
};
use serde_json::Value;

use crate::core_market::{https_host, resolve};
use crate::core_market_listing::Found;
use crate::handler::{Answer, Core, error, io_error, json as answer};
use crate::marketplace::{
    ENDUE_MARKET, RECORDS, Record, describe, kind_of, missing, read_bundle, read_index,
    theme_entry, verified,
};
use crate::perm::Target;

#[path = "core_market_pin.rs"]
pub(crate) mod pin;

/// Where market installs land, the endue index's URL prefix, the signed app markets and the app
/// market a development build lists (ADR 0836).
pub(crate) struct Market {
    pub(crate) dir: Option<PathBuf>,
    pub(crate) endue: String,
    pub(crate) signed: Vec<crate::market_sign::SignedMarket>,
    pub(crate) app_market: Option<String>,
    /// The desk's own release's list of official apps (ADR 0861).
    pub(crate) official: Option<crate::core_official::OfficialSource>,
}

impl Default for Market {
    fn default() -> Self {
        Self {
            dir: None,
            endue: ENDUE_MARKET.to_owned(),
            signed: crate::market_sign::shipped(),
            app_market: None,
            official: None,
        }
    }
}

impl Core {
    /// Land market installs in `dir` (`<data>/apps` in the app).
    pub fn with_market_dir(mut self, dir: PathBuf) -> Self {
        let reviews = dir.join(crate::core_app_review::FILE);
        self.screen_state_in_folder(&reviews, crate::core_app_review::readable);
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
            if let Err(why) = self.load_market_folder(&folder) {
                eprintln!("endue: {why}");
            }
        }
    }

    pub(crate) fn app_install(&self, caller: &str, params: AppInstallParams) -> Answer {
        self.check_market(caller, params.scope)?;
        // Another install of a removed app's id comes first: its kept copy goes (ADR 0929).
        self.forget_held(&params.id);
        // An app of the desk's own release installs only from its official list (ADR 0861).
        let (named, pinned) = (params.market.as_deref(), params.sha256.as_deref());
        let why = crate::core_app_origin::install_why(caller, params.why);
        if let Some(answer) = self.official_install(&params.id, named, &params.accept, pinned, why)
        {
            return answer;
        }
        let found = self.find(&params.id, named)?;
        let (entry, market) = (&found.entry, found.market.clone());
        // Not on a desk older than it asks, nor over a later version (ADR 0910).
        self.may_install(entry)?;
        // The bundle the person reviewed, or nothing: before any download (ADR 0863).
        pin::as_reviewed(entry, pinned)?;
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
        // None of the desk's own names from any market (ADR 0843), and no id the desk holds already
        // from elsewhere: a built-in's or another app's (ADR 0433).
        for id in &ids {
            self.id_free_for_market(id, &dir.join(&entry.id))?;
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
        let before = self
            .market_record(&entry.id)
            .filter(|_| self.app(&entry.id).is_some());
        // The version it replaces is kept to go back to (ADR 0912).
        self.land_keeping_previous(&entry.id, &target, manifest, &files)?;
        let record = Record {
            market: found.market.clone(),
            url: entry.url.clone(),
            version: entry.version.clone(),
            sha256: entry.sha256.clone(),
            permissions: asked.clone(),
            folder: Some(crate::core_market::folder_hash(&target, None)),
            withdrawn: None,
            official: None,
            back_from: None,
            publisher: Some(entry.publisher.clone()),
            updates: before.as_ref().and_then(|r| r.updates),
            at: Some(self.unix_now()),
            why: Some(why),
        };
        self.keep_record(&entry.id, &record)?;
        self.revoke_all(&entry.id);
        let mut app = self.install_again_or_first(&target, before.is_some());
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
        if params.keep == Some(true) {
            return self.remove_kept(&id);
        }
        if self.market_record(&id).is_none() {
            // One app.save wrote (or a person copied in) goes with its folder (ADR 0807).
            if self.remove_local(&id)? {
                return answer(AppRemoveResult { kept: None });
            }
            if self.app(&id).is_some() {
                let why = format!("{id} was not installed from a market");
                return Err(error(ErrorCode::InvalidParams, why));
            }
            return Err(error(ErrorCode::NotFound, format!("no app {id}")));
        }
        let dir = self.market_dir()?;
        let _ = fs::remove_file(self.record_file(&dir, &id));
        self.drop_bundles(&id, None);
        self.drop_previous(&id);
        // Takes back its grants and its nested apps' too.
        self.remove_app(&id);
        let folder = dir.join(&id);
        if folder.exists() {
            fs::remove_dir_all(&folder).map_err(io_error)?;
        }
        answer(AppRemoveResult { kept: None })
    }

    /// `url:<bundle URL>` for apps.lock when the market installed `id`.
    pub(crate) fn market_source(&self, id: &str) -> Option<String> {
        self.market_record(id)
            .map(|record| format!("url:{}", record.url))
    }

    /// Every entry of the markets in force, each id once (the first market wins), and the markets
    /// that could not be read. Market indexes first, then the theme markets.
    pub(crate) fn market_entries(&self) -> (Vec<Found>, Vec<MarketProblem>) {
        let (mut found, mut problems) = (Vec::<Found>::new(), Vec::new());
        let push = |market: &str, entry: MarketEntry, signer, found: &mut Vec<Found>| {
            if found.iter().any(|f| f.entry.id == entry.id) {
                return;
            }
            let signed = self.signed_market(market).is_some();
            let verified = signed || verified(market, &self.market.endue);
            found.push(Found::new(market, entry, verified, signer));
        };
        for market in self.market_indexes() {
            let signed = https_host(&market).and(self.signed_market(&market));
            // Only an index read as its signature allows is the market key's (ADR 0863).
            let signer = signed.is_some().then_some(MarketSigner::Market);
            let read = match (https_host(&market), signed) {
                (None, _) => Err(format!("{market} is not an https URL")),
                // A signed market's index is read only as its signature allows (ADR 0836).
                (Some(_), Some(signed)) => self.read_signed_index(&market, &signed),
                (Some(_), None) => self.get(&market).and_then(|bytes| read_index(&bytes)),
            };
            match read {
                Ok((index, notes)) => {
                    for mut entry in index.entries {
                        entry.url = resolve(&market, &entry.url);
                        push(&market, entry, signer, &mut found);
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
                Ok((index, left_out)) => {
                    for mut theme in index.themes {
                        theme.url = resolve(&market, &theme.url);
                        push(&market, theme_entry(theme), None, &mut found);
                    }
                    for message in left_out {
                        let market = market.clone();
                        problems.push(MarketProblem { market, message });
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

    pub(crate) fn keep_record(&self, id: &str, record: &Record) -> Result<(), BridgeError> {
        let dir = self.market_dir()?;
        let path = self.record_file(&dir, id);
        fs::create_dir_all(path.parent().unwrap_or(&dir)).map_err(io_error)?;
        let text = serde_json::to_vec_pretty(record).map_err(internal)?;
        fs::write(path, text).map_err(io_error)
    }

    pub(crate) fn record_file(&self, dir: &Path, id: &str) -> PathBuf {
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

    pub(crate) fn check_market(
        &self,
        caller: &str,
        scope: AppManagePermission,
    ) -> Result<(), BridgeError> {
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

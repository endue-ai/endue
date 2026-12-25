//! The official apps of the desk's own release (ADR 0861): market.list lists the apps of the
//! release's signed list (`desk_update::official`) before every market, and app.install takes one
//! only from that list. The list is read only after the updater key's signature checks, kept with
//! its signature in the market folder and read from there again with every check a fetched one
//! passes. A bundle lands only with its listed size and digest, a manifest that is the listed id,
//! version and kind and declares the listed permissions, through the landing every market install
//! uses; its record says which desk version's list installed it.

use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Arc;

use desk_bridge::{
    AppInstallResult, AppInstallWhy, BridgeError, ErrorCode, MarketEntry, MarketProblem, Permission,
};
use desk_update::official::{Kept, Lookup, Official};
use desk_update::{Transport, UpdateError};
use serde_json::Value;

use crate::core_market_listing::Found;
use crate::core_official_land::verified;
use crate::handler::{Answer, Core, error, json as answer};
use crate::install_guard::is_own;
use crate::marketplace::{RECORDS, describe, kind_of, missing};

#[path = "core_official_entry.rs"]
mod entry_of;
#[path = "core_official_minute.rs"]
mod minute;

use entry_of::entries;
pub(crate) use entry_of::entry;

/// Where the kept lists live in the market folder: `.market/official/<version>/`.
const KEPT: &str = "official";
const LIST: &str = "release.json";

/// Where a desk reads its own release's list: the updater key, the desk's version, the updater's
/// origin and how it reaches it.
pub(crate) struct OfficialSource {
    pubkey: String,
    pub(crate) version: String,
    origin: String,
    transport: Arc<dyn Transport>,
    /// What the start's check found (ADR 0861).
    pub(crate) state: crate::core_official_start::OfficialState,
    /// When the list last could not be had: market.list waits a minute to ask again.
    unhad: minute::Unhad,
    /// The updates folder, where a downloaded build carried the official apps the desk held
    /// (ADR 0864); none when the boot gave none.
    pub(crate) updates: Option<PathBuf>,
}

/// A verified list and its apps as market entries.
pub(crate) struct OfficialList {
    list: Official,
    entries: Vec<MarketEntry>,
}

impl OfficialSource {
    pub(crate) fn lookup(&self) -> Lookup<'_> {
        Lookup::new(&self.pubkey, &self.version).at(&self.origin)
    }

    /// The URL a problem names: the first place the list is read, else the origin.
    pub(crate) fn url(&self) -> String {
        let places = self.lookup().places().unwrap_or_default();
        places
            .into_iter()
            .next()
            .unwrap_or_else(|| self.origin.clone())
    }
}

impl Core {
    /// List and install the official apps of this desk's own release: the list of `version` at
    /// `origin`, checked with the updater key `pubkey`, read through `transport`.
    pub fn with_official_apps(
        mut self,
        pubkey: &str,
        version: &str,
        origin: &str,
        transport: Arc<dyn Transport>,
    ) -> Self {
        self.market.official = Some(OfficialSource {
            pubkey: pubkey.to_owned(),
            version: version.to_owned(),
            origin: origin.to_owned(),
            transport,
            state: Default::default(),
            unhad: Default::default(),
            updates: None,
        });
        self
    }

    /// Every entry market.list shows: the official list's first, then the markets' (an id the
    /// official list holds is not listed again), and what could not be read.
    pub(crate) fn listed_with_official(&self) -> (Vec<Found>, Vec<MarketProblem>) {
        let (mut found, mut problems) = (Vec::new(), Vec::new());
        match self.official_list(false) {
            None => {}
            Some(Ok(official)) => {
                self.check_waiting(&official.list);
                let (list, market) = (&official.list, official.list.url());
                found.extend(official.entries.into_iter().map(|entry| {
                    let groups = list.apps().get(&entry.id).and_then(|a| a.groups.as_ref());
                    Found::release(market, entry, groups)
                }));
            }
            Some(Err(problem)) => problems.push(problem),
        }
        let (markets, unread) = self.market_entries();
        let official: Vec<String> = found.iter().map(|f| f.entry.id.clone()).collect();
        found.extend(
            markets
                .into_iter()
                .filter(|f| !official.contains(&f.entry.id)),
        );
        problems.extend(unread);
        if let Some(source) = self.market.official.as_ref() {
            problems.extend(self.official_problems(&source.url()));
        }
        (found, problems)
    }

    /// app.install of `id` when the official list holds it and `market` names no market or one of
    /// the list's places, of the `pinned` bundle when given; none when the install is a market's.
    pub(crate) fn official_install(
        &self,
        id: &str,
        market: Option<&str>,
        accept: &[Permission],
        pinned: Option<&str>,
        why: AppInstallWhy,
    ) -> Option<Answer> {
        let source = self.market.official.as_ref()?;
        if !is_own(id) {
            return None;
        }
        if let Some(market) = market {
            let places = source.lookup().places().unwrap_or_default();
            if !places.iter().any(|place| place == market) {
                return None;
            }
        }
        let official = match self.official_list(true)? {
            Ok(official) => official,
            Err(problem) => {
                let why = format!("{id} cannot be installed: {}", problem.message);
                return Some(Err(error(ErrorCode::NotFound, why)));
            }
        };
        let entry = official.entries.iter().find(|e| e.id == id)?;
        // The bundle the person reviewed, or nothing: before any download (ADR 0863).
        if let Err(why) = crate::core_marketplace::pin::as_reviewed(entry, pinned) {
            return Some(Err(why));
        }
        Some(self.install_official(source, &official, entry, accept, why))
    }

    fn install_official(
        &self,
        source: &OfficialSource,
        official: &OfficialList,
        entry: &MarketEntry,
        accept: &[Permission],
        why: AppInstallWhy,
    ) -> Answer {
        let id = &entry.id;
        let asked = entry.permissions.clone().unwrap_or_default();
        let unaccepted = missing(&asked, accept);
        if !unaccepted.is_empty() {
            let named: Vec<String> = unaccepted.iter().map(describe).collect();
            let why = format!("{id} asks {} that was not accepted", named.join(", "));
            return Err(error(ErrorCode::PermissionDenied, why));
        }
        let target = self.market_dir()?.join(id);
        self.id_free_for_official(id, id, &target)?;
        if let Some(app) = self.installed_as_listed(entry, &target) {
            return answer(AppInstallResult { app });
        }
        let list = &official.list;
        let transport = source.transport.as_ref();
        let bytes = list
            .download(transport, id, &mut |_, _| {})
            .map_err(|why| not_downloaded(id, why))?;
        let invalid = |why: String| error(ErrorCode::InvalidParams, why);
        let verified = verified(entry, &bytes).map_err(invalid)?;
        let landed = self.land_official(list, entry, &verified, &bytes, &target, why);
        landed.map_err(|unlanded| unlanded.error)?;
        self.revoke_all(id);
        let app = self.admit_installed(source, list, id, &target)?;
        answer(AppInstallResult { app })
    }

    /// The app as it is when an official install of `entry`'s digest sits in `target` as it landed.
    fn installed_as_listed(
        &self,
        entry: &MarketEntry,
        target: &Path,
    ) -> Option<desk_bridge::AppInfo> {
        let record = self.market_record(&entry.id)?;
        if record.official.is_none() || record.sha256 != entry.sha256 {
            return None;
        }
        let app = self.app(&entry.id)?;
        let here = app
            .folder
            .as_ref()
            .is_some_and(|f| Path::new(f).starts_with(target));
        let as_landed = self.passed_official_check(&entry.id)
            && self.landed_as_recorded(&entry.id, target).is_ok();
        (here && as_landed).then_some(app)
    }

    /// The verified list of this desk's own release: the kept copy when it still passes, else one
    /// fetched and kept; within a minute of a list that could not be had, why, unless `ask_again`
    /// (an install). None when the desk has no official source.
    pub(crate) fn official_list(
        &self,
        ask_again: bool,
    ) -> Option<Result<OfficialList, MarketProblem>> {
        let source = self.market.official.as_ref()?;
        let lookup = source.lookup();
        let kept = self.kept_list(source);
        let kept_why = match kept.as_ref().map(|kept| lookup.reread(kept)) {
            Some(Ok(list)) => match entries(&list) {
                Ok(entries) => return Some(Ok(OfficialList { list, entries })),
                Err(why) => Some(why),
            },
            Some(Err(why)) => Some(why.to_string()),
            None => None,
        };
        let read = source.unhad.read(ask_again, || {
            let list = lookup.read(source.transport.as_ref());
            let list = list.map_err(|e| e.to_string())?;
            entries(&list).map(|entries| OfficialList { list, entries })
        });
        match read {
            Ok(official) => {
                // A list that cannot be kept is read again next time.
                let _ = self.keep_list(source, official.list.kept());
                Some(Ok(official))
            }
            Err(why) => {
                let mut message = format!(
                    "the official list of {} cannot be had: {why}",
                    source.version
                );
                if let Some(kept) = kept_why {
                    message.push_str(&format!("; its kept copy did not pass: {kept}"));
                }
                Some(Err(MarketProblem {
                    market: source.url(),
                    message,
                }))
            }
        }
    }

    /// `.market/official/<version>/`, and the places the list is read; none without a market folder
    /// or with a version that is no SemVer (no list has one).
    fn kept_dir(&self, source: &OfficialSource) -> Option<(PathBuf, Vec<String>)> {
        let dir = self.market.dir.as_ref()?;
        let places = source.lookup().places().ok()?;
        Some((dir.join(RECORDS).join(KEPT).join(&source.version), places))
    }

    /// The kept copy, unchecked: its bytes, its signature and where it was read, when that is one of
    /// the places the list is read.
    pub(crate) fn kept_list(&self, source: &OfficialSource) -> Option<Kept> {
        let (dir, places) = self.kept_dir(source)?;
        let bytes = fs::read(dir.join(LIST)).ok()?;
        let signature = fs::read_to_string(dir.join(format!("{LIST}.sig"))).ok()?;
        let url = fs::read_to_string(dir.join(format!("{LIST}.url"))).ok()?;
        places.contains(&url).then_some(Kept {
            url,
            bytes,
            signature,
        })
    }

    /// Keep a list that passed, with its signature and where it was read, for the next read.
    pub(crate) fn keep_list(&self, source: &OfficialSource, kept: &Kept) -> std::io::Result<()> {
        let (dir, _) = self.kept_dir(source).ok_or(std::io::ErrorKind::NotFound)?;
        fs::create_dir_all(&dir)?;
        fs::write(dir.join(LIST), &kept.bytes)?;
        fs::write(dir.join(format!("{LIST}.sig")), &kept.signature)?;
        fs::write(dir.join(format!("{LIST}.url")), &kept.url)
    }
}

/// The bundle's manifest is the listed id, version and kind and declares the listed permissions.
pub(crate) fn check_manifest(
    entry: &MarketEntry,
    manifest: &desk_bridge::AppManifest,
    asked: &[Permission],
) -> Result<(), String> {
    let id = &entry.id;
    let word = |kind: Value| kind.as_str().unwrap_or("?").to_owned();
    let (kind, listed) = (
        word(serde_json::json!(manifest.kind)),
        word(serde_json::json!(entry.kind)),
    );
    let same = manifest.id == *id && manifest.version == entry.version;
    if !same || kind_of(manifest.kind) != entry.kind {
        return Err(format!(
            "the official bundle of {id} is {} {} ({kind}), not the {id} {} ({listed}) its release lists",
            manifest.id, manifest.version, entry.version
        ));
    }
    let declared = manifest.permissions.clone().unwrap_or_default();
    let (more, fewer) = (missing(&declared, asked), missing(asked, &declared));
    if more.is_empty() && fewer.is_empty() {
        return Ok(());
    }
    let named = |list: &[Permission]| list.iter().map(describe).collect::<Vec<_>>().join(", ");
    let mut why =
        format!("the official bundle of {id} declares other permissions than its release lists");
    if !more.is_empty() {
        why.push_str(&format!(": it also declares {}", named(&more)));
    }
    if !fewer.is_empty() {
        why.push_str(&format!(": it does not declare {}", named(&fewer)));
    }
    Err(why)
}

/// A download the list refused (its size or digest) is the bundle's fault; any other failure the
/// network's or the disk's.
fn not_downloaded(id: &str, why: UpdateError) -> BridgeError {
    match why {
        UpdateError::Digest(said) | UpdateError::Manifest(said) => {
            error(ErrorCode::InvalidParams, said)
        }
        other => error(
            ErrorCode::IoError,
            format!("the official bundle of {id} could not be downloaded: {other}"),
        ),
    }
}

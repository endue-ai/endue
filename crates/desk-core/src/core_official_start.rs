//! An official app at every start (ADR 0861): it loads only when the kept list of the running desk
//! version passes every check a fetched one passes, lists it, the kept bundle has the listed size
//! and digest, and its folder is exactly what landing that bundle writes. Nothing the desk wrote
//! itself (the record, its folder hash, its permissions) is evidence: the record only has to say
//! the official list installed the app, which narrows and never widens. The permissions are the
//! verified list's. An app that passes is served only as its bundle has it, from the digests held
//! here, which only this check sets; one that fails is not installed for the run, and market.list
//! names it. The start reads nothing from the network: an app left out for want of a kept list is
//! checked again once market.list has read the list.

use std::collections::BTreeMap;
use std::fs;
use std::io;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, MutexGuard};

use desk_bridge::{AppInfo, AppManifest, BridgeError, ErrorCode, MarketEntry, MarketProblem};
use desk_update::official::Official;
use desk_update::verify::sha256_hex;

use crate::app_landing::landed_files;
use crate::core_official::{OfficialSource, check_manifest, entry};
use crate::core_official_land::official_kind;
use crate::handler::{Core, error};
use crate::install_guard::is_own;
use crate::marketplace::{RECORDS, read_official_bundle};
use crate::official_folder::{Digests, compare, relative};

/// Where the kept bundles live: `.market/official/bundles/<id>-<sha256>.desk-app`.
const BUNDLES: &str = "official/bundles";

/// What the official check found this run. Only `admit` writes `passed`.
#[derive(Default)]
pub(crate) struct OfficialState {
    passed: Mutex<BTreeMap<String, Passed>>,
    /// Left out for want of a kept list that passes: checked once one is read.
    waiting: Mutex<BTreeMap<String, PathBuf>>,
    left: Mutex<BTreeMap<String, LeftOut>>,
}

/// An app that passed: its folder and its files' digests.
#[derive(Clone)]
struct Passed {
    root: PathBuf,
    files: Arc<Digests>,
}

/// What passed: the listed entry, the manifest as the registry takes it and its files' digests.
type Checked = (MarketEntry, AppManifest, Digests);

/// Why an app was left out; with the version its record names when its list names another.
struct LeftOut {
    why: String,
    update: Option<String>,
}

fn held<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
}

impl Core {
    /// The start's hand-over for a market folder of `id`: true when it is an official app's, which
    /// this check loaded or left out; false leaves it to the market folder's own rules, which
    /// refuse a desk name (no official source, or a built-in holds the id).
    pub(crate) fn start_official(&self, id: &str, folder: &Path) -> bool {
        let name = folder
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or_default();
        if !is_own(id) && !is_own(name) {
            return false;
        }
        if name != id {
            let why = format!("its folder {name} declares {id}: an official app's is named for it");
            eprintln!("endue: {name} is not installed: {why}");
            return true;
        }
        let Some(source) = self.market.official.as_ref() else {
            return false;
        };
        if self.registry().installer_holds(id) {
            return false;
        }
        match self.kept_official(source) {
            Ok(list) => drop(self.admit(source, &list, id, folder)),
            Err(why) => {
                let version = &source.version;
                let why = format!(
                    "no list of {version} that passes is kept ({why}); it is checked once market.list reads the list"
                );
                held(&source.state.waiting).insert(id.to_owned(), folder.to_path_buf());
                self.leave_out(source, id, why, None);
            }
        }
        true
    }

    /// The kept list of the running version, read again with every check a fetched one passes.
    fn kept_official(&self, source: &OfficialSource) -> Result<Official, String> {
        let kept = self.kept_list(source).ok_or("none is kept")?;
        source.lookup().reread(&kept).map_err(|why| why.to_string())
    }

    /// Check the apps left out for want of a list against `list`, read now.
    pub(crate) fn check_waiting(&self, list: &Official) {
        let Some(source) = self.market.official.as_ref() else {
            return;
        };
        let waiting = std::mem::take(&mut *held(&source.state.waiting));
        if waiting.is_empty() {
            return;
        }
        let _hold = self.hold_lock();
        for (id, folder) in waiting {
            if self.app(&id).is_none() {
                drop(self.admit(source, list, &id, &folder));
            }
        }
    }

    /// After an official install landed in `folder`: the same check, or the app goes.
    pub(crate) fn admit_installed(
        &self,
        source: &OfficialSource,
        list: &Official,
        id: &str,
        folder: &Path,
    ) -> Result<AppInfo, BridgeError> {
        self.admit(source, list, id, folder).map_err(|why| {
            self.remove_app(id);
            let why = format!("{id} does not pass the official check: {why}");
            error(ErrorCode::InvalidParams, why)
        })
    }

    /// Install `id` from `folder` with the list's permissions when it passes; else leave it out.
    fn admit(
        &self,
        source: &OfficialSource,
        list: &Official,
        id: &str,
        folder: &Path,
    ) -> Result<AppInfo, String> {
        // An earlier pass of this folder stays in place while it is checked again, so its files are
        // served only as the bundle that passed has them, never unchecked; it goes when the check
        // fails.
        let (entry, manifest, files) = match self.check_official(list, id, folder) {
            Ok(passed) => passed,
            Err((why, update)) => {
                self.forget_folder(source, folder);
                self.leave_out(source, id, why.clone(), update);
                return Err(why);
            }
        };
        let passed = Passed {
            root: folder.to_path_buf(),
            files: Arc::new(files),
        };
        held(&source.state.passed).insert(id.to_owned(), passed);
        held(&source.state.left).remove(id);
        held(&source.state.waiting).remove(id);
        let asked = entry.permissions.unwrap_or_default();
        // As the manifest the check read from the bundle's bytes: the registry does not read the
        // folder's app.json again, so one swapped after the check never loads.
        let info = self.install_app_as(folder, manifest);
        // The list's permissions go to the app that passed, never to an installer's app that kept
        // its id (ADR 0862).
        if self.passed_official_check(id) {
            self.grant_pack(id, &asked);
            self.grant_installed(id, asked);
        }
        Ok(info)
    }

    /// The listed entry, the manifest and the files' digests when `folder` is the official app `id`
    /// as `list` signed it; else why not, and the version installed when the list names another.
    fn check_official(
        &self,
        list: &Official,
        id: &str,
        folder: &Path,
    ) -> Result<Checked, (String, Option<String>)> {
        let plain = |why: String| (why, None);
        let record = self.market_record(id).filter(|r| r.official.is_some());
        let record =
            record.ok_or_else(|| plain("the desk's official list did not install it".into()))?;
        let version = list.version();
        let listed = list.apps().get(id);
        let listed = listed
            .ok_or_else(|| plain(format!("the official list of {version} does not list it")))?;
        let entry = entry(id, listed, version).map_err(plain)?;
        let update = (record.sha256 != listed.sha256).then(|| record.version.clone());
        let bytes = match fs::read(self.bundle_file(id, &listed.sha256).unwrap_or_default()) {
            Ok(bytes) => bytes,
            Err(_) if update.is_some() => {
                let why = format!(
                    "the official list of {version} lists {} {}: update it",
                    id, listed.version
                );
                return Err((why, update));
            }
            Err(why) => return Err(plain(format!("its kept bundle cannot be read: {why}"))),
        };
        let size = u64::try_from(bytes.len()).unwrap_or(u64::MAX);
        if size != listed.size || sha256_hex(&bytes) != listed.sha256 {
            return Err(plain(
                "its kept bundle is not the one its release lists".into(),
            ));
        }
        let (bundle, files) = read_official_bundle(&bytes)
            .map_err(|why| plain(format!("its kept bundle is {why}")))?;
        let manifest = &bundle.manifest;
        let asked = entry.permissions.clone().unwrap_or_default();
        check_manifest(&entry, manifest, &asked).map_err(plain)?;
        official_kind(manifest, &files).map_err(plain)?;
        let landed = landed_files(manifest, &files).map_err(|why| plain(why.to_string()))?;
        let digests = compare(folder, &landed).map_err(plain)?;
        let read = registered(folder, &landed).map_err(plain)?;
        Ok((entry, read, digests))
    }

    fn leave_out(&self, source: &OfficialSource, id: &str, why: String, update: Option<String>) {
        eprintln!("endue: {id} is not installed: {why}");
        held(&source.state.left).insert(id.to_owned(), LeftOut { why, update });
    }

    /// Every passed app whose files are `folder`'s is no longer one.
    fn forget_folder(&self, source: &OfficialSource, folder: &Path) {
        held(&source.state.passed).retain(|_, passed| passed.root != folder);
    }

    /// `id` is no longer an app that passed: it was removed.
    pub(crate) fn forget_official(&self, id: &str) {
        if let Some(source) = self.market.official.as_ref() {
            held(&source.state.passed).remove(id);
        }
    }

    /// Whether `id` is an official app that passed the official check in this run (ADR 0861) and
    /// still holds its id from the folder that passed (ADR 0862).
    pub fn passed_official_check(&self, id: &str) -> bool {
        self.passed_in_place(id).is_some()
    }

    /// What passed of `id`, while the registry holds `id` as the official app of that folder.
    fn passed_in_place(&self, id: &str) -> Option<Passed> {
        let source = self.market.official.as_ref()?;
        let passed = held(&source.state.passed).get(id).cloned()?;
        let holds = self.registry().official_folder(id)? == passed.root;
        holds.then_some(passed)
    }

    /// The bytes of `file` of the app `id` when it passed the official check and holds its id: as
    /// its bundle has them, else refused. An app the check registered that has no pass in place is
    /// refused every file. None for any other app, which is served as before.
    pub(crate) fn official_file(&self, id: &str, file: &Path) -> Option<io::Result<Vec<u8>>> {
        let refused = |why: &str| {
            Err(io::Error::new(
                io::ErrorKind::PermissionDenied,
                why.to_owned(),
            ))
        };
        let Some(passed) = self.passed_in_place(id) else {
            // An app the official check registered serves nothing without its pass (ADR 0862).
            let official = self.registry().official_folder(id);
            return official.map(|_| refused("the app has not passed the official check"));
        };
        let Some(digest) =
            relative(&passed.root, file).and_then(|name| passed.files.get(&name).cloned())
        else {
            return Some(refused("not a file of the app's signed bundle"));
        };
        Some(desk_sys::fs::read(file).and_then(|bytes| {
            if sha256_hex(&bytes) == digest {
                Ok(bytes)
            } else {
                refused("the file changed since its signed bundle landed")
            }
        }))
    }

    /// The problems market.list shows for the official apps left out this run.
    pub(crate) fn official_problems(&self, market: &str) -> Vec<MarketProblem> {
        let Some(source) = self.market.official.as_ref() else {
            return Vec::new();
        };
        let left = held(&source.state.left);
        let problem = |(id, left): (&String, &LeftOut)| MarketProblem {
            market: market.to_owned(),
            message: format!("{id} is not installed: {}", left.why),
        };
        left.iter().map(problem).collect()
    }

    /// Whether the official check left `id` out this run or keeps it waiting for a list.
    pub(crate) fn official_kept_out(&self, id: &str) -> bool {
        self.market.official.as_ref().is_some_and(|source| {
            held(&source.state.left).contains_key(id)
                || held(&source.state.waiting).contains_key(id)
        })
    }

    /// The version installed of an official app left out because its list names another.
    pub(crate) fn official_update(&self, id: &str) -> Option<String> {
        let source = self.market.official.as_ref()?;
        held(&source.state.left).get(id)?.update.clone()
    }

    /// Keep the bundle of `id` as downloaded; the bundles it no longer uses go.
    pub(crate) fn keep_bundle(&self, id: &str, sha256: &str, bytes: &[u8]) -> io::Result<()> {
        let file = self
            .bundle_file(id, sha256)
            .ok_or(io::ErrorKind::NotFound)?;
        fs::create_dir_all(file.parent().unwrap_or(&file))?;
        fs::write(&file, bytes)?;
        self.drop_bundles(id, Some(sha256));
        Ok(())
    }

    /// Remove the kept bundles of `id`, but the one of `keep`.
    pub(crate) fn drop_bundles(&self, id: &str, keep: Option<&str>) {
        let Some(dir) = self.bundles_dir() else {
            return;
        };
        for entry in fs::read_dir(&dir).into_iter().flatten().flatten() {
            let name = entry.file_name();
            let sha = name.to_str().and_then(|n| {
                n.strip_prefix(id)?
                    .strip_prefix('-')?
                    .strip_suffix(".desk-app")
            });
            let hex = |s: &str| s.len() == 64 && s.chars().all(|c| c.is_ascii_hexdigit());
            if sha.is_some_and(|sha| hex(sha) && Some(sha) != keep) {
                let _ = fs::remove_file(entry.path());
            }
        }
    }

    fn bundle_file(&self, id: &str, sha256: &str) -> Option<PathBuf> {
        Some(self.bundles_dir()?.join(format!("{id}-{sha256}.desk-app")))
    }

    fn bundles_dir(&self) -> Option<PathBuf> {
        Some(self.market.dir.as_ref()?.join(RECORDS).join(BUNDLES))
    }
}

/// The manifest as the registry reads it from a folder that holds exactly `landed`: the landed
/// app.json, validated as every app.json is. Read from the bundle's bytes, never from the disk.
fn registered(folder: &Path, landed: &BTreeMap<String, Vec<u8>>) -> Result<AppManifest, String> {
    let text = landed
        .get("app.json")
        .map(|bytes| String::from_utf8_lossy(bytes));
    let text = text.ok_or("its signed bundle lands no app.json")?;
    crate::manifest::validate(folder, &text).map_err(|problems| problems.join("; "))
}

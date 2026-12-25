//! The first start after an update for the core's tests (#1837, ADR 0864): a desk before the update
//! that holds this repository's Database and Astronomy, the files the updater leaves in the build's
//! folder of the updates folder (named as `desk_update::carry` names them), and the desk after the
//! update started in the boot's order. Its grants, settings, store and app states live in files
//! under the data folder, so a later desk over the same folder reads what an earlier one kept.
#![allow(dead_code)]

use std::fs;
use std::path::{Path, PathBuf};

use base64::Engine as _;
use base64::engine::general_purpose::STANDARD;
use desk_core::{Core, Prompter};
use desk_update::HeldApp;
use desk_update::carry::{APPS, CARRIED, HELD, HeldList, LIST, LIST_PLACE, LIST_SIGNATURE};
use desk_update::verify::sha256_hex;
use serde_json::{Value, json};

use super::official::{ACME, MarketKey, Net, UpdaterKey, list_url_at, listed, release};
use super::official_desk::{bare, install, market_dir, ready};
use super::official_measure::repo_bundle;
use super::official_trust::{listed_as, publish_at, repo_dir, set_enabled};

/// The desk's version before the update, and after it.
pub const BEFORE: &str = "0.1.0";
pub const AFTER: &str = "0.2.0";
pub const DATABASE: &str = "endue.database";
pub const ASTRONOMY: &str = "endue.astronomy";

/// The updates folder, `<data>/updates`.
pub fn updates(home: &Path) -> PathBuf {
    home.join("data/updates")
}

/// The build's folder of `version` in the updates folder.
pub fn build_dir(home: &Path, version: &str) -> PathBuf {
    updates(home).join(version)
}

/// The names of the carried files left in the build's folder of `version`.
pub fn carried_left(home: &Path, version: &str) -> Vec<&'static str> {
    let folder = build_dir(home, version);
    let here = |name: &&&str| fs::symlink_metadata(folder.join(name)).is_ok();
    CARRIED.iter().filter(here).copied().collect()
}

/// An app of this repository as a release lists it: its id, its list entry (the bundle goes on
/// `net`), its bundle's bytes and the permissions it asks.
pub struct Built {
    pub id: String,
    pub entry: Value,
    pub bytes: Vec<u8>,
    pub asks: Value,
}

/// The bundle of `apps/<folder>`, with `extra` (path, text) added to its files when given, so that
/// its digest is another.
pub fn built(net: &Net, folder: &str, extra: Option<(&str, &str)>) -> Built {
    let (id, manifest, mut bytes) = repo_bundle(folder);
    if let Some((path, text)) = extra {
        let mut bundle: Value = serde_json::from_slice(&bytes).unwrap();
        bundle["files"][path] = json!(STANDARD.encode(text));
        bytes = serde_json::to_vec(&bundle).unwrap();
    }
    let version = manifest["version"].as_str().unwrap().to_owned();
    let asks = manifest.get("permissions").cloned().unwrap_or(json!([]));
    let entry = listed(net, &id, &version, "app", asks.clone(), bytes.clone());
    Built {
        id,
        entry,
        bytes,
        asks,
    }
}

/// The `release.json` of the desk at `version` listing `apps`.
pub fn list_of(version: &str, apps: &[&Built]) -> Vec<u8> {
    let apps: serde_json::Map<String, Value> = apps
        .iter()
        .map(|app| (app.id.clone(), app.entry.clone()))
        .collect();
    release(version, Some(Value::Object(apps)))
}

/// The name a carried bundle of `id` with `bytes` has: `<id>-<sha256>.desk-app`.
pub fn bundle_name(id: &str, bytes: &[u8]) -> String {
    format!("{id}-{}.desk-app", sha256_hex(bytes))
}

/// Leave in the build's folder of `version` what the updater leaves: `list` signed by `key`, read at
/// the place a desk at `version` reads it, `held.json` naming `held`, and the bundles `bundles`
/// (file name, bytes) under `apps/`.
pub fn carry(
    home: &Path,
    key: &UpdaterKey,
    version: &str,
    list: &[u8],
    held: &[HeldApp],
    bundles: &[(String, Vec<u8>)],
) {
    let folder = build_dir(home, version);
    fs::create_dir_all(folder.join(APPS)).unwrap();
    fs::write(folder.join(LIST), list).unwrap();
    fs::write(folder.join(LIST_SIGNATURE), key.sign(list)).unwrap();
    fs::write(folder.join(LIST_PLACE), list_url_at(version)).unwrap();
    let held = HeldList {
        version: version.to_owned(),
        apps: held.to_vec(),
    };
    fs::write(folder.join(HELD), serde_json::to_vec_pretty(&held).unwrap()).unwrap();
    for (name, bytes) in bundles {
        fs::write(folder.join(APPS).join(name), bytes).unwrap();
    }
}

/// The carried bundle of `app`, named as the updater names it.
pub fn carried(app: &Built) -> (String, Vec<u8>) {
    (bundle_name(&app.id, &app.bytes), app.bytes.clone())
}

/// A desk over `home`'s data folder at `version`, with `key`'s official source when given, the
/// updates folder, and `prompter` when given; its grants, settings and store kept in files.
pub fn desk_files(
    home: &Path,
    net: &Net,
    key: Option<&UpdaterKey>,
    version: &str,
    prompter: Option<Give>,
) -> Core {
    let data = home.join("data");
    let core = bare(home, net, key.map(|key| (key, version)), &MarketKey::new())
        .with_grant_file(data.join("grants.json"))
        .with_settings_file(data.join("settings.json"))
        .with_store_file(data.join("store.json"))
        .with_carried_apps(updates(home));
    let core = match prompter {
        Some(give) => give(core),
        None => core,
    };
    ready(core, json!([ACME]))
}

/// What a test gives a desk before it is ready: its prompter.
pub type Give = Box<dyn FnOnce(Core) -> Core>;

/// `with` as the desk's prompter.
pub fn asking(with: impl Prompter + 'static) -> Option<Give> {
    Some(Box::new(move |core: Core| core.with_prompter(with)))
}

/// The desk before the update, at `BEFORE`: the installer carries `installer` (folders under
/// `apps/`); `official` (folders) are installed from its release list.
pub fn before(
    home: &Path,
    net: &Net,
    key: &UpdaterKey,
    installer: &[&str],
    official: &[&str],
    prompter: Option<Give>,
) -> Core {
    let core = desk_files(home, net, Some(key), BEFORE, prompter);
    for folder in installer {
        core.install_app(&repo_dir(folder), true);
    }
    let apps: Vec<Built> = official.iter().map(|f| built(net, f, None)).collect();
    if !apps.is_empty() {
        let listed: serde_json::Map<String, Value> = apps
            .iter()
            .map(|app| (app.id.clone(), app.entry.clone()))
            .collect();
        publish_at(net, key, BEFORE, Value::Object(listed));
        for app in &apps {
            install(&core, &app.id, app.asks.clone(), None).unwrap();
        }
    }
    core
}

/// Start `core` as the boot does: the installer's `installer` (folders under `apps/`), then what the
/// update carried, then the market folder with the official check.
pub fn start(core: &Core, installer: &[&str]) {
    for folder in installer {
        core.install_app(&repo_dir(folder), true);
    }
    core.install_carried_apps();
    core.install_market_apps();
}

/// The desk after the update at `AFTER`, started with the installer carrying `installer`.
pub fn after(
    home: &Path,
    net: &Net,
    key: &UpdaterKey,
    installer: &[&str],
    prompter: Option<Give>,
) -> Core {
    let core = desk_files(home, net, Some(key), AFTER, prompter);
    start(&core, installer);
    core
}

/// The held app `id` of `held`, with its permissions replaced by `permissions`.
pub fn holding(held: &[HeldApp], id: &str, permissions: Vec<Value>) -> Vec<HeldApp> {
    let mut held = held.to_vec();
    for app in held.iter_mut().filter(|app| app.id == id) {
        app.permissions = permissions.clone();
    }
    held
}

/// What app.list says of `id`: whether it is on.
pub fn enabled(core: &Core, id: &str) -> Option<bool> {
    core.apps()
        .into_iter()
        .find(|app| app.id == id)
        .map(|app| app.enabled)
}

/// Both apps held from the installer before the update, both carried: the desk at `BEFORE`'s
/// held apps, and Database's and Astronomy's bundles as the `AFTER` list names them.
pub fn both_carried(tag: &str) -> (PathBuf, Net, UpdaterKey, Built, Built) {
    let (home, net, key) = (super::support::home(tag), Net::default(), UpdaterKey::new());
    let desk = before(&home, &net, &key, &["database", "astronomy"], &[], None);
    // Both on, as the person left them.
    set_enabled(&desk, DATABASE, true);
    set_enabled(&desk, ASTRONOMY, true);
    let held = desk.held_own_apps();
    let (database, astronomy) = (
        built(&net, "database", None),
        built(&net, "astronomy", None),
    );
    let list = list_of(AFTER, &[&database, &astronomy]);
    let bundles = [carried(&database), carried(&astronomy)];
    carry(&home, &key, AFTER, &list, &held, &bundles);
    net.forget_requests();
    (home, net, key, database, astronomy)
}

/// `id` is loaded as the desk's own, from its market folder, passed.
pub fn loaded(core: &Core, home: &Path, id: &str) {
    let (built_in, folder) = listed_as(core, id).unwrap_or_else(|| panic!("{id} is not listed"));
    assert!(built_in, "{id}");
    assert!(
        Path::new(&folder).starts_with(market_dir(home).join(id)),
        "{id}: {folder}"
    );
    assert!(core.passed_official_check(id), "{id}");
}

pub fn not_installed(core: &Core, id: &str) {
    assert!(!core.apps().iter().any(|app| app.id == id), "{id}");
    assert!(!core.passed_official_check(id), "{id}");
}

/// Where the list of the desk after the update is kept.
pub fn kept_dir_after(home: &Path) -> std::path::PathBuf {
    market_dir(home).join(".market/official").join(AFTER)
}

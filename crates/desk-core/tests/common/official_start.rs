//! The start of a desk with official apps for the core's tests (#1825): a second `Core` over the same
//! data folder, a list kept for a desk version as the updater would keep it, the kept bundles, and
//! the folder hash a market record holds, written again as a program that edits the record would.
#![allow(dead_code)]

use std::fs;
use std::path::{Path, PathBuf};

use super::support::home;
use desk_core::Core;
use desk_update::verify::sha256_hex;
use serde_json::{Value, json};

use super::official::{
    ACME, ASTRO, MarketKey, Net, UpdaterKey, VERSION, app_bundle, asks, list_url_at, listed,
    publish, publish_astro, release,
};
use super::official_desk::{desk_at, granted, install, list, market_dir, official_desk};

/// A second official app of these tests.
pub const SECOND: &str = "endue.second-test";

/// Publish the desk's list holding `ASTRO` 1.2.0 and `SECOND` 1.0.0; answers `ASTRO`'s entry.
pub fn publish_two(net: &Net, key: &UpdaterKey) -> Value {
    let astro = listed(
        net,
        ASTRO,
        "1.2.0",
        "app",
        asks(),
        app_bundle(ASTRO, "1.2.0", asks(), 0),
    );
    let second = app_bundle(SECOND, "1.0.0", asks(), 1);
    let second = listed(net, SECOND, "1.0.0", "app", asks(), second);
    let apps = json!({ ASTRO: astro.clone(), SECOND: second });
    publish(net, key, release(VERSION, Some(apps)));
    astro
}

/// A second desk over `home`'s data folder at `version`, started as the app starts it: the market
/// folder's apps installed once.
pub fn restart_at(home: &Path, net: &Net, key: &UpdaterKey, version: &str) -> Core {
    let core = desk_at(
        home,
        net,
        Some((key, version)),
        &MarketKey::new(),
        json!([ACME]),
    );
    core.install_market_apps();
    core
}

/// A second desk at the desk's own version.
pub fn restart(home: &Path, net: &Net, key: &UpdaterKey) -> Core {
    restart_at(home, net, key, VERSION)
}

/// Where the list of the desk at `version` is kept.
pub fn kept_dir_at(home: &Path, version: &str) -> PathBuf {
    market_dir(home).join(".market/official").join(version)
}

/// Keep `bytes` as the list of the desk at `version`, signed by `key`, read at its place.
pub fn keep_bytes(home: &Path, key: &UpdaterKey, version: &str, bytes: &[u8]) {
    let dir = kept_dir_at(home, version);
    fs::create_dir_all(&dir).unwrap();
    fs::write(dir.join("release.json"), bytes).unwrap();
    fs::write(dir.join("release.json.sig"), key.sign(bytes)).unwrap();
    fs::write(dir.join("release.json.url"), list_url_at(version)).unwrap();
}

/// Keep the list of the desk at `version` listing `apps`, as the updater would after an update.
pub fn keep_list(home: &Path, key: &UpdaterKey, version: &str, apps: Value) {
    keep_bytes(home, key, version, &release(version, Some(apps)));
}

/// Where the kept bundles live.
pub fn bundles_dir(home: &Path) -> PathBuf {
    market_dir(home).join(".market/official/bundles")
}

/// The kept bundles' names, sorted.
pub fn bundles(home: &Path) -> Vec<String> {
    let entries = fs::read_dir(bundles_dir(home))
        .into_iter()
        .flatten()
        .flatten();
    let mut names: Vec<String> = entries
        .map(|e| e.file_name().to_string_lossy().into_owned())
        .collect();
    names.sort();
    names
}

/// The kept bundle of `id` with `bytes`, as the release names it.
pub fn bundle_path(home: &Path, id: &str, bytes: &[u8]) -> PathBuf {
    bundles_dir(home).join(format!("{id}-{}.desk-app", sha256_hex(bytes)))
}

/// The folder hash a market record keeps (ADR 0836), as anyone can compute it.
pub fn folder_hash(dir: &Path) -> String {
    let (mut folders, mut files) = (vec![dir.to_path_buf()], Vec::new());
    while let Some(folder) = folders.pop() {
        for entry in fs::read_dir(&folder).unwrap().flatten() {
            if entry.file_type().unwrap().is_dir() {
                folders.push(entry.path());
            } else {
                files.push(entry.path());
            }
        }
    }
    files.sort();
    let mut all = Vec::new();
    for file in files {
        let name = file.strip_prefix(dir).unwrap().to_string_lossy();
        let bytes = fs::read(&file).unwrap();
        all.extend_from_slice(name.replace('\\', "/").as_bytes());
        all.push(0);
        all.extend_from_slice(&u64::try_from(bytes.len()).unwrap().to_le_bytes());
        all.extend_from_slice(&bytes);
    }
    sha256_hex(&all)
}

/// Rewrite the record of `id` with `change` applied.
pub fn edit_record(home: &Path, id: &str, change: impl FnOnce(&mut Value)) {
    let path = market_dir(home).join(format!(".market/{id}.json"));
    let mut record: Value = serde_json::from_slice(&fs::read(&path).unwrap()).unwrap();
    change(&mut record);
    fs::write(&path, serde_json::to_vec_pretty(&record).unwrap()).unwrap();
}

/// The `market.list` problems that name `id`.
pub fn problems_naming(listed: &Value, id: &str) -> Vec<String> {
    let problems = listed["problems"].as_array().unwrap();
    let messages = problems.iter().filter_map(|p| p["message"].as_str());
    messages
        .filter(|m| m.contains(id))
        .map(str::to_owned)
        .collect()
}

/// How `market.list` lists `id`: its state.
pub fn state_of(listed: &Value, id: &str) -> Option<String> {
    let entries = listed["entries"].as_array().unwrap();
    let entry = entries.iter().find(|e| e["entry"]["id"] == id)?;
    entry["state"].as_str().map(str::to_owned)
}

/// A desk that installed `ASTRO` 1.2.0 from its list: its home, network and updater key.
pub fn installed_astro(tag: &str) -> (PathBuf, Net, UpdaterKey) {
    let (home, net, key) = (home(tag), Net::default(), UpdaterKey::new());
    let core = official_desk(&home, &net, &key);
    publish_astro(&net, &key, "1.2.0");
    install(&core, ASTRO, asks(), None).unwrap();
    net.forget_requests();
    (home, net, key)
}

pub fn folder(home: &std::path::Path) -> PathBuf {
    market_dir(home).join(ASTRO)
}

/// `ASTRO` is left out of `core`: not registered, no grants, one problem naming it holding `said`.
pub fn left_out(core: &desk_core::Core, net: &Net, tag: &str, said: &str) {
    assert!(net.requests().is_empty(), "{tag}: {:?}", net.requests());
    assert!(!core.apps().iter().any(|p| p.id == ASTRO), "{tag}");
    assert!(granted(core, ASTRO).is_empty(), "{tag}");
    assert!(!core.passed_official_check(ASTRO), "{tag}");
    net.set_down(true);
    let problems = problems_naming(&list(core), ASTRO);
    net.set_down(false);
    assert_eq!(problems.len(), 1, "{tag}: {problems:?}");
    assert!(
        problems[0].contains(said),
        "{tag}: {} does not say {said}",
        problems[0]
    );
}

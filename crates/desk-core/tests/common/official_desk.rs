//! A desk for the official apps' tests (#1820): its market folder, lock and settings, the calls the
//! tests make as the runtime, and what they read back from the disk.
#![allow(dead_code)]

use std::collections::BTreeMap;
use std::fs;
use std::path::{Path, PathBuf};

use desk_bridge::{BridgeError, ErrorCode};
use desk_core::{Core, SignedMarket};
use serde_json::{Value, json};

use super::official::{ACME, MarketKey, Net, ORIGIN, SIGNED, UpdaterKey, VERSION};
use super::support::{app_manage, call, grant};

pub const RUNTIME: &str = "desk";

pub fn market_dir(home: &Path) -> PathBuf {
    home.join("data/apps")
}

/// Where the desk keeps its verified list.
pub fn kept_dir(home: &Path) -> PathBuf {
    market_dir(home).join(".market/official").join(VERSION)
}

/// A desk with a market folder, a lock, the test's network, the signed market of `market_key` and,
/// with `updater`, its official source at `ORIGIN`, reading the market indexes `indexes`.
pub fn desk(
    home: &Path,
    net: &Net,
    updater: Option<&UpdaterKey>,
    market_key: &MarketKey,
    indexes: Value,
) -> Core {
    desk_at(
        home,
        net,
        updater.map(|key| (key, VERSION)),
        market_key,
        indexes,
    )
}

/// `desk`, its official source for the desk at the version `updater` names.
pub fn desk_at(
    home: &Path,
    net: &Net,
    updater: Option<(&UpdaterKey, &str)>,
    market_key: &MarketKey,
    indexes: Value,
) -> Core {
    ready(bare(home, net, updater, market_key), indexes)
}

/// The core `desk_at` makes, before the runtime's grants and the market settings: a test can give
/// it more before it is `ready`.
pub fn bare(
    home: &Path,
    net: &Net,
    updater: Option<(&UpdaterKey, &str)>,
    market_key: &MarketKey,
) -> Core {
    let mut core = Core::new(desk_core::Roots {
        home: home.to_path_buf(),
    })
    .with_app_store(home.join("data/apps.json"))
    .with_lock_file(home.join(".desk/apps.lock"))
    .with_themes_dir(home.join("data/themes"))
    .with_market_dir(market_dir(home))
    .with_endue_market("https://market.endue.test/market/")
    .with_signed_markets(vec![SignedMarket {
        prefix: SIGNED.to_owned(),
        keys: vec![market_key.public()],
    }])
    .with_app_market(None)
    .with_theme_fetch(net.fetch());
    if let Some((key, version)) = updater {
        core = core.with_official_apps(&key.public(), version, ORIGIN, net.transport());
    }
    core
}

/// `core` with the runtime's grants and the market settings, reading the market indexes `indexes`.
pub fn ready(core: Core, indexes: Value) -> Core {
    grant(&core, RUNTIME, app_manage());
    grant(&core, RUNTIME, json!({ "permission": "perm:manage" }));
    for (key, value) in [
        ("market.indexes", indexes),
        ("theme.markets", json!([])),
        ("design.markets", json!([])),
    ] {
        let params = json!({ "key": key, "value": value });
        call(&core, RUNTIME, "settings.set", params).unwrap();
    }
    core
}

/// A desk with its official source and the second market.
pub fn official_desk(home: &Path, net: &Net, key: &UpdaterKey) -> Core {
    desk(home, net, Some(key), &MarketKey::new(), json!([ACME]))
}

pub fn list(core: &Core) -> Value {
    let params = json!({ "scope": app_manage() });
    call(core, RUNTIME, "market.list", params).unwrap()
}

/// The ids `market.list` answered, in order.
pub fn ids(listed: &Value) -> Vec<String> {
    let entries = listed["entries"].as_array().unwrap();
    let ids = entries.iter().map(|e| e["entry"]["id"].as_str().unwrap());
    ids.map(str::to_owned).collect()
}

pub fn install(
    core: &Core,
    id: &str,
    accept: Value,
    market: Option<&str>,
) -> Result<Value, BridgeError> {
    let mut params = json!({ "id": id, "accept": accept, "scope": app_manage() });
    if let Some(market) = market {
        params["market"] = json!(market);
    }
    call(core, RUNTIME, "app.install", params)
}

pub fn remove(core: &Core, id: &str) -> Result<Value, BridgeError> {
    let params = json!({ "app": id, "scope": app_manage() });
    call(core, RUNTIME, "app.remove", params)
}

/// What `caller` holds, as perm.list lists it.
pub fn granted(core: &Core, caller: &str) -> Vec<Value> {
    let scope = json!({ "scope": { "permission": "perm:manage" } });
    let listed = call(core, RUNTIME, "perm.list", scope).unwrap();
    let grants = listed["grants"].as_array().unwrap();
    let mine = grants.iter().filter(|g| g["caller"] == caller);
    mine.map(|g| g["grant"]["permission"].clone()).collect()
}

pub fn installed(core: &Core, id: &str) -> Option<String> {
    let app = core.apps().into_iter().find(|p| p.id == id)?;
    app.manifest.map(|m| m.version)
}

/// The record kept beside a market or official install.
pub fn record(home: &Path, id: &str) -> Option<Value> {
    let text = fs::read(market_dir(home).join(format!(".market/{id}.json"))).ok()?;
    serde_json::from_slice(&text).ok()
}

pub fn lock_text(home: &Path) -> String {
    fs::read_to_string(home.join(".desk/apps.lock")).unwrap_or_default()
}

/// The market folder's entries but the hidden `.market`, by name as a disk lists them in any order:
/// no step of a landing stays behind.
pub fn landed(home: &Path) -> Vec<String> {
    let entries = fs::read_dir(market_dir(home))
        .into_iter()
        .flatten()
        .flatten();
    let names = entries.map(|e| e.file_name().to_string_lossy().into_owned());
    let mut names: Vec<String> = names.filter(|n| n != ".market").collect();
    names.sort();
    names
}

/// Every file under `dir` by relative path, with its bytes.
pub fn snapshot(dir: &Path) -> BTreeMap<String, Vec<u8>> {
    let (mut folders, mut files) = (vec![dir.to_path_buf()], BTreeMap::new());
    while let Some(folder) = folders.pop() {
        for entry in fs::read_dir(&folder).into_iter().flatten().flatten() {
            let path = entry.path();
            if path.is_dir() {
                folders.push(path);
            } else {
                let name = path.strip_prefix(dir).unwrap().to_string_lossy();
                files.insert(name.into_owned(), fs::read(&path).unwrap());
            }
        }
    }
    files
}

/// A signed market of the test at `SIGNED` listing `entries`, with an empty withdrawn list.
pub fn publish_signed(net: &Net, key: &MarketKey, entries: Value) {
    let index = json!({ "format": "desk-market-index/1", "entries": entries });
    let index = serde_json::to_vec(&index).unwrap();
    let at = format!("{SIGNED}index.json");
    net.put(&format!("{at}.minisig"), key.sign(&index, "index.json"));
    net.put(&at, index);
    let none = json!({ "format": "desk-market-withdrawn/1", "versions": [] });
    let none = serde_json::to_vec(&none).unwrap();
    let at = format!("{SIGNED}withdrawn.json");
    net.put(&format!("{at}.minisig"), key.sign(&none, "withdrawn.json"));
    net.put(&at, none);
}

/// Assert `answer` is refused with `code` and a reason holding each of `words`; `tag` names the case.
pub fn refused(answer: Result<Value, BridgeError>, code: ErrorCode, words: &[&str], tag: &str) {
    let refusal = answer.expect_err(tag);
    let message = &refusal.message;
    assert_eq!(refusal.code, code, "{tag}: {message}");
    let holds = words.iter().all(|w| message.contains(w));
    assert!(holds, "{tag}: {message} does not say {words:?}");
}

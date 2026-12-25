//! A signed app market for the integration tests (ADR 0836): its key made for the run, an index and a
//! withdrawn list signed at the times a test gives, ui apps with one page and the permissions a test
//! names, and a desk that reads only that market. The network is a map the test gives.
#![allow(dead_code)]

use std::collections::BTreeMap;
use std::io::Cursor;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};

use base64::Engine as _;
use desk_core::{Core, SignedMarket, ThemeFetch};
use desk_update::verify::sha256_hex;
use serde_json::{Value, json};

use super::support::{app_manage, call, grant, roots};

pub const RUNTIME: &str = "desk";
pub const MARKET: &str = "https://apps.market.test/";
pub const INDEX: &str = "https://apps.market.test/index.json";
pub const WITHDRAWN: &str = "https://apps.market.test/withdrawn.json";

/// The pages by URL, and every URL the desk asked for, in order.
#[derive(Clone, Default)]
pub struct Web(
    pub Arc<Mutex<BTreeMap<String, Vec<u8>>>>,
    pub Arc<Mutex<Vec<String>>>,
);

impl Web {
    pub fn put(&self, url: &str, bytes: Vec<u8>) {
        self.0.lock().unwrap().insert(url.to_owned(), bytes);
    }

    pub fn fetch(&self) -> Box<ThemeFetch> {
        let web = self.clone();
        Box::new(move |url: &str| {
            web.1.lock().unwrap().push(url.to_owned());
            let page = web.0.lock().unwrap().get(url).cloned();
            page.ok_or_else(|| format!("{url} answered 404"))
        })
    }

    /// The URLs asked for since the last call, and forget them.
    pub fn asked(&self) -> Vec<String> {
        std::mem::take(&mut *self.1.lock().unwrap())
    }
}

/// The market's signing key, as minisign makes it.
pub struct Key(minisign::KeyPair);

impl Key {
    pub fn new() -> Self {
        Self(minisign::KeyPair::generate_unencrypted_keypair().unwrap())
    }

    /// The public key's line, as the desk ships it.
    pub fn public(&self) -> String {
        let file = self.0.pk.to_box().unwrap().into_string();
        file.lines().nth(1).unwrap().to_owned()
    }

    /// A `.minisig` for `bytes`, its trusted comment naming `file` and `time`.
    pub fn sign(&self, bytes: &[u8], file: &str, time: u64) -> Vec<u8> {
        let comment = format!("timestamp:{time}\tfile:{file}\tmarket:test");
        let signature = minisign::sign(
            Some(&self.0.pk),
            &self.0.sk,
            Cursor::new(bytes),
            Some(&comment),
            Some("signature from the test market"),
        )
        .unwrap();
        signature.into_string().into_bytes()
    }
}

/// A desk whose one market is the signed one at `MARKET`.
pub fn desk(home: &Path, web: &Web, key: &Key) -> Core {
    let core = Core::new(roots(home))
        .with_app_store(home.join("data/apps.json"))
        .with_lock_file(home.join(".desk/apps.lock"))
        .with_themes_dir(home.join("data/themes"))
        .with_market_dir(market_dir(home))
        .with_signed_markets(vec![SignedMarket {
            prefix: MARKET.to_owned(),
            keys: vec![key.public()],
        }])
        .with_app_market(Some(INDEX.to_owned()))
        .with_theme_fetch(web.fetch());
    grant(&core, RUNTIME, app_manage());
    grant(&core, RUNTIME, json!({ "permission": "perm:manage" }));
    let set = |key: &str, value: Value| {
        let params = json!({ "key": key, "value": value });
        call(&core, RUNTIME, "settings.set", params).unwrap();
    };
    set("market.indexes", json!([]));
    set("theme.markets", json!([]));
    set("design.markets", json!([]));
    core
}

pub fn market_dir(home: &Path) -> PathBuf {
    home.join("data/apps")
}

/// One app a market lists: its id, version and the permissions it asks.
pub struct Listed<'a>(pub &'a str, pub &'a str, pub Value);

/// A ui app (code) with one page that names its version.
pub fn bundle(id: &str, version: &str, permissions: &Value) -> Vec<u8> {
    let manifest = json!({ "id": id, "name": id, "version": version, "kind": "ui",
        "entry": "ui/index.html", "permissions": permissions });
    let page = base64::engine::general_purpose::STANDARD.encode(format!("<p>{id} {version}</p>"));
    let bundle =
        json!({ "format": "desk-app/1", "manifest": manifest, "files": { "ui/index.html": page } });
    serde_json::to_vec(&bundle).unwrap()
}

/// Publish `apps` in the market, its index signed at `time`, and an empty withdrawn list. Answers
/// each bundle's sha256 by `id@version`.
pub fn publish(web: &Web, key: &Key, apps: &[Listed], time: u64) -> BTreeMap<String, String> {
    publish_by(web, key, apps, time, "Test")
}

/// As `publish`, every entry naming `publisher`.
pub fn publish_by(
    web: &Web,
    key: &Key,
    apps: &[Listed],
    time: u64,
    publisher: &str,
) -> BTreeMap<String, String> {
    let mut entries = Vec::new();
    let mut shas = BTreeMap::new();
    for Listed(id, version, permissions) in apps {
        let bytes = bundle(id, version, permissions);
        let url = format!("bundles/{}.desk-app", sha256_hex(&bytes));
        shas.insert(format!("{id}@{version}"), sha256_hex(&bytes));
        entries.push(json!({
            "id": id, "kind": "app", "name": id, "version": version, "publisher": publisher,
            "license": "MIT", "url": url, "sha256": sha256_hex(&bytes), "size": bytes.len(),
            "permissions": permissions
        }));
        web.put(&format!("{MARKET}{url}"), bytes);
    }
    let index = serde_json::to_vec(&json!({ "format": "desk-market-index/1", "entries": entries }))
        .unwrap();
    web.put(INDEX, index.clone());
    let signature = key.sign(&index, "index.json", time);
    web.put(&format!("{INDEX}.minisig"), signature);
    withdraw(web, key, &[], time);
    shas
}

/// Publish the market's withdrawn list, signed at `time`: (id, version, sha256, reason).
pub fn withdraw(web: &Web, key: &Key, versions: &[(&str, &str, &str, &str)], time: u64) {
    let versions: Vec<Value> = versions
        .iter()
        .map(|(id, version, sha, reason)| json!({ "id": id, "version": version, "sha256": sha, "reason": reason, "withdrawn_at": "2026-12-23T00:00:00Z" }))
        .collect();
    let list =
        serde_json::to_vec(&json!({ "format": "desk-market-withdrawn/1", "versions": versions }))
            .unwrap();
    web.put(WITHDRAWN, list.clone());
    let signature = key.sign(&list, "withdrawn.json", time);
    web.put(&format!("{WITHDRAWN}.minisig"), signature);
}

pub fn list(core: &Core) -> Value {
    let params = json!({ "scope": app_manage() });
    call(core, RUNTIME, "market.list", params).unwrap()
}

/// The listing of `id`, which the market must list.
pub fn listing(core: &Core, id: &str) -> Value {
    let listed = list(core);
    let entries = listed["entries"].as_array().unwrap();
    let found = entries.iter().find(|e| e["entry"]["id"] == id);
    found
        .cloned()
        .unwrap_or_else(|| panic!("{id} is not listed: {listed}"))
}

/// Install `id` as its market lists it, accepting what it asks.
pub fn install(core: &Core, id: &str) -> Result<Value, desk_bridge::BridgeError> {
    let accept = listing(core, id)["entry"]["permissions"].clone();
    let params = json!({ "id": id, "accept": accept, "scope": app_manage() });
    call(core, RUNTIME, "app.install", params)
}

pub fn app(core: &Core, id: &str) -> Option<desk_bridge::AppInfo> {
    core.apps().into_iter().find(|p| p.id == id)
}

/// The version of `id` installed now.
pub fn version(core: &Core, id: &str) -> Option<String> {
    app(core, id).and_then(|p| p.manifest).map(|m| m.version)
}

/// The permissions `caller` holds, by name.
pub fn granted(core: &Core, caller: &str) -> Vec<String> {
    let params = json!({ "scope": { "permission": "perm:manage" } });
    let listed = call(core, RUNTIME, "perm.list", params).unwrap();
    let grants = listed["grants"].as_array().unwrap();
    grants
        .iter()
        .filter(|g| g["caller"] == caller)
        .filter_map(|g| {
            g["grant"]["permission"]["permission"]
                .as_str()
                .map(str::to_owned)
        })
        .collect()
}

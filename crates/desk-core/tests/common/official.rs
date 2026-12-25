//! The official apps of a desk's own release for the core's tests (#1820): an in-memory release
//! origin that answers `release.json`, its `.sig` and the bundles and counts what it is asked, the
//! updater key and a signed market's key, each made for the run, and `.desk-app` bundles built here.
//! Nothing key-like is committed and nothing touches the network.
#![allow(dead_code)]

use std::collections::BTreeMap;
use std::io::Cursor;

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};

use base64::Engine as _;
use base64::engine::general_purpose::STANDARD;
use desk_core::ThemeFetch;
use desk_update::verify::sha256_hex;
use desk_update::{Transport, UpdateError};
use serde_json::{Value, json};

/// The updater's origin as the desk is given it, and the desk's own version.
pub const ORIGIN: &str = "https://releases.example.test/desk";
pub const VERSION: &str = "0.6.0";
/// The second market: an unsigned index of views.
pub const ACME: &str = "https://market.acme.test/index.json";
/// A signed app market of the test (ADR 0836).
pub const SIGNED: &str = "https://apps.market.test/";
pub const SIGNED_INDEX: &str = "https://apps.market.test/index.json";
/// The id the official list holds in these tests: no built-in carries it.
pub const ASTRO: &str = "endue.astro-test";

/// Where the desk's own release list is read: a bucket under the origin.
pub fn list_url() -> String {
    list_url_at(VERSION)
}

/// Where the list of the desk at `version` is read.
pub fn list_url_at(version: &str) -> String {
    format!("{ORIGIN}/releases/{version}/release.json")
}

/// What the network holds, the requests the updater's transport was asked, and whether it is down.
/// The markets read the same map through the theme fetch, which the transport's state leaves alone.
#[derive(Clone, Default)]
pub struct Net(Arc<Inner>);

#[derive(Default)]
pub struct Inner {
    files: Mutex<BTreeMap<String, Vec<u8>>>,
    requests: Mutex<Vec<String>>,
    downloads: Mutex<Vec<String>>,
    fetched: Mutex<Vec<String>>,
    down: AtomicBool,
    cut: Mutex<Vec<String>>,
}

impl Net {
    pub fn put(&self, url: &str, bytes: Vec<u8>) {
        self.0.files.lock().unwrap().insert(url.to_owned(), bytes);
    }

    /// Every request through the transport, gets and downloads, in order.
    pub fn requests(&self) -> Vec<String> {
        self.0.requests.lock().unwrap().clone()
    }

    pub fn downloads(&self) -> Vec<String> {
        self.0.downloads.lock().unwrap().clone()
    }

    /// Every URL the markets read through the theme fetch, in order.
    pub fn fetched(&self) -> Vec<String> {
        self.0.fetched.lock().unwrap().clone()
    }

    pub fn forget_requests(&self) {
        self.0.requests.lock().unwrap().clear();
        self.0.downloads.lock().unwrap().clear();
        self.0.fetched.lock().unwrap().clear();
    }

    /// The theme fetch cannot reach any URL starting with `prefix` (no answer, not a status).
    pub fn cut(&self, prefix: &str) {
        self.0.cut.lock().unwrap().push(prefix.to_owned());
    }

    pub fn set_down(&self, down: bool) {
        self.0.down.store(down, Ordering::SeqCst);
    }

    pub fn transport(&self) -> Arc<dyn Transport> {
        Arc::new(self.clone())
    }

    pub fn fetch(&self) -> Box<ThemeFetch> {
        let net = self.clone();
        Box::new(move |url: &str| {
            net.0.fetched.lock().unwrap().push(url.to_owned());
            if net.0.cut.lock().unwrap().iter().any(|p| url.starts_with(p)) {
                return Err(format!("{url} could not be reached"));
            }
            let page = net.0.files.lock().unwrap().get(url).cloned();
            page.ok_or_else(|| format!("{url} answered 404"))
        })
    }

    fn answer(&self, url: &str) -> Result<Vec<u8>, UpdateError> {
        self.0.requests.lock().unwrap().push(url.to_owned());
        if self.0.down.load(Ordering::SeqCst) {
            return Err(UpdateError::Network(format!("{url} could not be reached")));
        }
        let found = self.0.files.lock().unwrap().get(url).cloned();
        found.ok_or_else(|| UpdateError::Network(format!("404 {url}")))
    }
}

impl Transport for Net {
    fn get(&self, url: &str) -> Result<Vec<u8>, UpdateError> {
        self.answer(url)
    }

    fn download(
        &self,
        url: &str,
        progress: &mut dyn FnMut(u64, Option<u64>),
    ) -> Result<Vec<u8>, UpdateError> {
        self.0.downloads.lock().unwrap().push(url.to_owned());
        let bytes = self.answer(url)?;
        let total = u64::try_from(bytes.len()).unwrap();
        progress(total, Some(total));
        Ok(bytes)
    }
}

/// The updater's minisign key pair in the Tauri encoding.
pub struct UpdaterKey(minisign::KeyPair);

impl UpdaterKey {
    pub fn new() -> Self {
        Self(minisign::KeyPair::generate_unencrypted_keypair().unwrap())
    }

    pub fn public(&self) -> String {
        STANDARD.encode(self.0.pk.to_box().unwrap().into_string())
    }

    pub fn sign(&self, data: &[u8]) -> Vec<u8> {
        self.sign_with(data, "timestamp:1700000000\tfile:release.json")
    }

    /// A build's artifact signed for `version`, as the Tauri CLI signs one.
    pub fn sign_for(&self, data: &[u8], version: &str) -> Vec<u8> {
        self.sign_with(
            data,
            &format!("timestamp:1700000000\tfile:artifact\tversion:{version}"),
        )
    }

    fn sign_with(&self, data: &[u8], comment: &str) -> Vec<u8> {
        let signature = minisign::sign(
            Some(&self.0.pk),
            &self.0.sk,
            Cursor::new(data),
            Some(comment),
            Some("signature from tauri secret key"),
        )
        .unwrap();
        STANDARD.encode(signature.into_string()).into_bytes()
    }
}

/// A signed app market's key, as `market_sign` reads it.
pub struct MarketKey(minisign::KeyPair);

impl MarketKey {
    pub fn new() -> Self {
        Self(minisign::KeyPair::generate_unencrypted_keypair().unwrap())
    }

    pub fn public(&self) -> String {
        let file = self.0.pk.to_box().unwrap().into_string();
        file.lines().nth(1).unwrap().to_owned()
    }

    pub fn sign(&self, bytes: &[u8], file: &str) -> Vec<u8> {
        let comment = format!("timestamp:100\tfile:{file}\tmarket:test");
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

/// A `ui` app's manifest asking `permissions`.
pub fn manifest(id: &str, version: &str, permissions: Value) -> Value {
    json!({ "id": id, "name": "Astro", "version": version, "kind": "ui",
        "entry": "ui/index.html", "permissions": permissions })
}

/// A view app's manifest.
pub fn view_manifest(id: &str, version: &str, permissions: Value) -> Value {
    json!({ "id": id, "name": id, "version": version, "kind": "view", "permissions": permissions,
        "view": { "id": id, "version": version, "title": "Board",
            "requires": { "tasks": { "kinds": ["task"] } },
            "layout": { "type": "list", "binding": { "kinds": ["task"], "sources": ["$tasks"] } } } })
}

/// A `.desk-app` of `manifest` with `files` (path, text).
pub fn bundle(manifest: Value, files: &[(String, String)]) -> Vec<u8> {
    let files: serde_json::Map<String, Value> = files
        .iter()
        .map(|(path, text)| (path.clone(), json!(STANDARD.encode(text))))
        .collect();
    let bundle = json!({ "format": "desk-app/1", "manifest": manifest, "files": files });
    serde_json::to_vec(&bundle).unwrap()
}

/// The `ui` app `id` at `version`: its page and `extra` small files more.
pub fn app_bundle(id: &str, version: &str, permissions: Value, extra: usize) -> Vec<u8> {
    let mut files = vec![("ui/index.html".to_owned(), format!("<p>{id} {version}</p>"))];
    for n in 0..extra {
        files.push((format!("assets/{n:04}.txt"), format!("{n}")));
    }
    bundle(manifest(id, version, permissions), &files)
}

/// What the app asks in these tests.
pub fn asks() -> Value {
    json!([{ "permission": "net:fetch", "hosts": ["api.example.test"] }])
}

/// The bundle's URL on the origin.
pub fn bundle_url(id: &str, bytes: &[u8]) -> String {
    format!("{ORIGIN}/apps/{id}-{}.desk-app", sha256_hex(bytes))
}

/// The list's entry for `bytes` as `id` at `version`, of `kind`, asking `permissions`; the bundle
/// goes on the network at its URL.
pub fn listed(
    net: &Net,
    id: &str,
    version: &str,
    kind: &str,
    permissions: Value,
    bytes: Vec<u8>,
) -> Value {
    let url = bundle_url(id, &bytes);
    let entry = json!({
        "version": version, "kind": kind, "name": "Astro 테스트", "url": url,
        "sha256": sha256_hex(&bytes), "size": bytes.len(), "permissions": permissions
    });
    net.put(&url, bytes);
    entry
}

/// A `release.json` that says it is `version`'s; with `apps`, its `desk.apps`.
pub fn release(version: &str, apps: Option<Value>) -> Vec<u8> {
    let mut desk = json!({ "commit": "c46d12b", "artifacts": {} });
    if let Some(apps) = apps {
        desk["apps"] = apps;
    }
    let document = json!({ "version": version, "platforms": {}, "desk": desk });
    serde_json::to_vec_pretty(&document).unwrap()
}

/// Publish `bytes` as the desk's list, signed by `key`.
pub fn publish(net: &Net, key: &UpdaterKey, bytes: Vec<u8>) {
    net.put(&format!("{}.sig", list_url()), key.sign(&bytes));
    net.put(&list_url(), bytes);
}

/// Publish the desk's list holding `ASTRO` alone: `bytes` at `version`, listed as `kind` asking
/// `permissions`.
pub fn publish_astro_as(
    net: &Net,
    key: &UpdaterKey,
    version: &str,
    kind: &str,
    permissions: Value,
    bytes: Vec<u8>,
) -> String {
    let entry = listed(net, ASTRO, version, kind, permissions, bytes);
    publish(
        net,
        key,
        release(VERSION, Some(json!({ ASTRO: entry.clone() }))),
    );
    entry["url"].as_str().unwrap().to_owned()
}

/// Publish the desk's list holding `ASTRO` at `version`, asking `asks()`; answers its bundle URL.
pub fn publish_astro(net: &Net, key: &UpdaterKey, version: &str) -> String {
    let bytes = app_bundle(ASTRO, version, asks(), 0);
    publish_astro_as(net, key, version, "app", asks(), bytes)
}

/// A market index's entry for `bytes` at `url`.
pub fn market_entry(id: &str, kind: &str, url: &str, bytes: &[u8], permissions: Value) -> Value {
    json!({ "id": id, "kind": kind, "name": id, "version": "1.0.0", "publisher": "Acme",
        "license": "MIT", "url": url, "sha256": sha256_hex(bytes), "size": bytes.len(),
        "permissions": permissions })
}

/// Publish the second market, an unsigned index of views: `acme.board`, and `extra` entries more.
pub fn publish_acme(net: &Net, extra: Vec<Value>) {
    let bytes = bundle(view_manifest("acme.board", "1.0.0", json!([])), &[]);
    let url = "https://market.acme.test/board.desk-app";
    let mut entries = vec![market_entry("acme.board", "view", url, &bytes, json!([]))];
    entries.extend(extra);
    net.put(url, bytes);
    let index = json!({ "format": "desk-market-index/1", "entries": entries });
    net.put(ACME, serde_json::to_vec(&index).unwrap());
}

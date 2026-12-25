//! A signed app market (ADR 0836): its index lists and its code apps install only when the index's
//! minisign signature verifies with a key the desk has, names `index.json` and is no older than the
//! last one accepted; a withdrawn version is turned off and does not install; the last good copy
//! serves while the market is away; and a market app whose folder changed is not loaded at start.
//! The network is a map the test gives, never the real one.

mod support;

use std::collections::BTreeMap;
use std::fs;
use std::io::Cursor;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};

use base64::Engine as _;
use desk_bridge::ErrorCode;
use desk_core::{Core, SignedMarket, ThemeFetch};
use desk_update::verify::sha256_hex;
use serde_json::{Value, json};
use support::{app_manage, call, grant, home, roots};

const RUNTIME: &str = "desk";
const MARKET: &str = "https://apps.market.test/";
const INDEX: &str = "https://apps.market.test/index.json";
const WITHDRAWN: &str = "https://apps.market.test/withdrawn.json";

#[derive(Clone, Default)]
struct Web(Arc<Mutex<BTreeMap<String, Vec<u8>>>>);

impl Web {
    fn put(&self, url: &str, bytes: Vec<u8>) {
        self.0.lock().unwrap().insert(url.to_owned(), bytes);
    }

    fn clear(&self) {
        self.0.lock().unwrap().clear();
    }

    fn fetch(&self) -> Box<ThemeFetch> {
        let web = self.clone();
        Box::new(move |url: &str| {
            let page = web.0.lock().unwrap().get(url).cloned();
            page.ok_or_else(|| format!("{url} answered 404"))
        })
    }
}

/// The market's signing key, as minisign makes it.
struct Key(minisign::KeyPair);

impl Key {
    fn new() -> Self {
        Self(minisign::KeyPair::generate_unencrypted_keypair().unwrap())
    }

    /// The public key's line, as the desk ships it.
    fn public(&self) -> String {
        let file = self.0.pk.to_box().unwrap().into_string();
        file.lines().nth(1).unwrap().to_owned()
    }

    /// A `.minisig` for `bytes`, its trusted comment naming `file` and `time`.
    fn sign(&self, bytes: &[u8], file: &str, time: u64) -> Vec<u8> {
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

fn desk(home: &Path, web: &Web, key: &Key) -> Core {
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
    let set = |key: &str, value: Value| {
        let params = json!({ "key": key, "value": value });
        call(&core, RUNTIME, "settings.set", params).unwrap();
    };
    set("market.indexes", json!([]));
    set("theme.markets", json!([]));
    set("design.markets", json!([]));
    core
}

fn market_dir(home: &Path) -> PathBuf {
    home.join("data/apps")
}

/// A ui app (code) with one page.
fn bundle(id: &str, version: &str) -> Vec<u8> {
    let manifest = json!({ "id": id, "name": id, "version": version, "kind": "ui",
        "entry": "ui/index.html", "permissions": [] });
    let page = base64::engine::general_purpose::STANDARD.encode(format!("<p>{id} {version}</p>"));
    let bundle =
        json!({ "format": "desk-app/1", "manifest": manifest, "files": { "ui/index.html": page } });
    serde_json::to_vec(&bundle).unwrap()
}

/// Publish `apps` (id, version) in the market, its index signed at `time` for `file`, and an
/// empty withdrawn list.
fn publish(web: &Web, key: &Key, apps: &[(&str, &str)], time: u64) -> BTreeMap<String, String> {
    let mut entries = Vec::new();
    let mut shas = BTreeMap::new();
    for (id, version) in apps {
        let bytes = bundle(id, version);
        let url = format!("bundles/{}.desk-app", sha256_hex(&bytes));
        shas.insert(format!("{id}@{version}"), sha256_hex(&bytes));
        entries.push(json!({
            "id": id, "kind": "app", "name": id, "version": version, "publisher": "Test",
            "license": "MIT", "url": url, "sha256": sha256_hex(&bytes), "size": bytes.len(),
            "permissions": []
        }));
        web.put(&format!("{MARKET}{url}"), bytes);
    }
    let index = serde_json::to_vec(&json!({ "format": "desk-market-index/1", "entries": entries }))
        .unwrap();
    web.put(INDEX, index.clone());
    web.put(
        &format!("{INDEX}.minisig"),
        key.sign(&index, "index.json", time),
    );
    withdraw(web, key, &[], time);
    shas
}

/// Publish the market's withdrawn list: (id, version, sha256, reason).
fn withdraw(web: &Web, key: &Key, versions: &[(&str, &str, &str, &str)], time: u64) {
    let versions: Vec<Value> = versions
        .iter()
        .map(|(id, version, sha, reason)| json!({ "id": id, "version": version, "sha256": sha, "reason": reason, "withdrawn_at": "2026-12-19T00:00:00Z" }))
        .collect();
    let list =
        serde_json::to_vec(&json!({ "format": "desk-market-withdrawn/1", "versions": versions }))
            .unwrap();
    web.put(WITHDRAWN, list.clone());
    web.put(
        &format!("{WITHDRAWN}.minisig"),
        key.sign(&list, "withdrawn.json", time),
    );
}

fn list(core: &Core) -> Value {
    call(
        core,
        RUNTIME,
        "market.list",
        json!({ "scope": app_manage() }),
    )
    .unwrap()
}

fn ids(listed: &Value) -> Vec<String> {
    let entries = listed["entries"].as_array().unwrap();
    entries
        .iter()
        .map(|e| e["entry"]["id"].as_str().unwrap().to_owned())
        .collect()
}

fn problems(listed: &Value) -> String {
    listed["problems"].to_string()
}

fn install(core: &Core, id: &str) -> Result<Value, desk_bridge::BridgeError> {
    let params = json!({ "id": id, "accept": [], "scope": app_manage() });
    call(core, RUNTIME, "app.install", params)
}

fn app(core: &Core, id: &str) -> Option<desk_bridge::AppInfo> {
    core.apps().into_iter().find(|p| p.id == id)
}

#[test]
fn a_signed_index_lists_its_apps_verified_and_a_code_app_installs() {
    let (home, web, key) = (home("signed-ok"), Web::default(), Key::new());
    let core = desk(&home, &web, &key);
    publish(&web, &key, &[("market.clock", "1.0.0")], 100);

    let listed = list(&core);
    assert_eq!(ids(&listed), ["market.clock"], "{}", problems(&listed));
    assert_eq!(listed["entries"][0]["verified"], true);
    install(&core, "market.clock").unwrap();
    let installed = app(&core, "market.clock").expect("installed");
    assert_eq!(installed.manifest.unwrap().version, "1.0.0");
    assert!(installed.enabled);
}

#[test]
fn an_index_that_does_not_check_lists_nothing_and_says_why() {
    let (home, web, key) = (home("signed-bad"), Web::default(), Key::new());
    let core = desk(&home, &web, &key);

    // Another key.
    let other = Key::new();
    publish(&web, &other, &[("market.clock", "1.0.0")], 100);
    let listed = list(&core);
    assert!(ids(&listed).is_empty());
    assert!(
        problems(&listed).contains("does not match"),
        "{}",
        problems(&listed)
    );
    assert_eq!(
        install(&core, "market.clock").unwrap_err().code,
        ErrorCode::NotFound
    );

    // A byte changed after it was signed.
    publish(&web, &key, &[("market.clock", "1.0.0")], 100);
    let mut index = fs_get(&web, INDEX);
    index.push(b' ');
    web.put(INDEX, index);
    let listed = list(&core);
    assert!(ids(&listed).is_empty());
    assert!(
        problems(&listed).contains("does not match"),
        "{}",
        problems(&listed)
    );

    // A signature for another of the market's files.
    publish(&web, &key, &[("market.clock", "1.0.0")], 100);
    let index = fs_get(&web, INDEX);
    web.put(
        &format!("{INDEX}.minisig"),
        key.sign(&index, "withdrawn.json", 100),
    );
    let listed = list(&core);
    assert!(ids(&listed).is_empty());
    assert!(
        problems(&listed).contains("not index.json"),
        "{}",
        problems(&listed)
    );

    // No signature at all.
    publish(&web, &key, &[("market.clock", "1.0.0")], 100);
    web.0.lock().unwrap().remove(&format!("{INDEX}.minisig"));
    assert!(ids(&list(&core)).is_empty());
}

fn fs_get(web: &Web, url: &str) -> Vec<u8> {
    web.0.lock().unwrap().get(url).cloned().unwrap()
}

#[test]
fn an_index_older_than_one_already_read_is_refused() {
    let (home, web, key) = (home("signed-old"), Web::default(), Key::new());
    let core = desk(&home, &web, &key);
    publish(&web, &key, &[("market.clock", "1.1.0")], 200);
    assert_eq!(ids(&list(&core)), ["market.clock"]);

    // Replayed: an index signed before the one the desk read, with an older version in it.
    publish(&web, &key, &[("market.clock", "1.0.0")], 150);
    let listed = list(&core);
    assert!(ids(&listed).is_empty());
    assert!(problems(&listed).contains("older"), "{}", problems(&listed));

    // The same time again is the same file: it still reads.
    publish(&web, &key, &[("market.clock", "1.1.0")], 200);
    assert_eq!(ids(&list(&core)), ["market.clock"]);
}

#[test]
fn a_withdrawn_version_is_turned_off_stays_off_and_does_not_install() {
    let (home, web, key) = (home("signed-withdrawn"), Web::default(), Key::new());
    let core = desk(&home, &web, &key);
    let shas = publish(
        &web,
        &key,
        &[("market.clock", "1.0.0"), ("market.timer", "1.0.0")],
        100,
    );
    install(&core, "market.clock").unwrap();

    let clock = &shas["market.clock@1.0.0"];
    let timer = &shas["market.timer@1.0.0"];
    withdraw(
        &web,
        &key,
        &[
            ("market.clock", "1.0.0", clock, "shows the wrong zone"),
            ("market.timer", "1.0.0", timer, "broken"),
        ],
        101,
    );
    let listed = list(&core);
    assert!(ids(&listed).is_empty(), "withdrawn entries are not listed");
    assert!(
        problems(&listed).contains("shows the wrong zone"),
        "{}",
        problems(&listed)
    );
    assert!(!app(&core, "market.clock").unwrap().enabled, "turned off");
    let on = call(
        &core,
        RUNTIME,
        "app.setEnabled",
        json!({ "app": "market.clock", "enabled": true, "scope": app_manage() }),
    );
    assert_eq!(on.unwrap_err().code, ErrorCode::PermissionDenied);
    assert_eq!(
        install(&core, "market.timer").unwrap_err().code,
        ErrorCode::NotFound
    );

    // A new version replaces the withdrawn one and runs again.
    publish(&web, &key, &[("market.clock", "1.0.1")], 102);
    withdraw(
        &web,
        &key,
        &[("market.clock", "1.0.0", clock, "shows the wrong zone")],
        102,
    );
    install(&core, "market.clock").unwrap();
    let clock = app(&core, "market.clock").unwrap();
    assert!(clock.enabled);
    assert_eq!(clock.manifest.unwrap().version, "1.0.1");
}

#[test]
fn the_last_good_copy_serves_while_the_market_is_away() {
    let (home, web, key) = (home("signed-away"), Web::default(), Key::new());
    let core = desk(&home, &web, &key);
    publish(&web, &key, &[("market.clock", "1.0.0")], 100);
    assert_eq!(ids(&list(&core)), ["market.clock"]);

    web.clear();
    let listed = list(&core);
    assert_eq!(ids(&listed), ["market.clock"], "{}", problems(&listed));
}

#[test]
fn a_market_app_whose_folder_changed_is_not_loaded_at_start() {
    let (home, web, key) = (home("signed-folder"), Web::default(), Key::new());
    {
        let core = desk(&home, &web, &key);
        publish(
            &web,
            &key,
            &[("market.clock", "1.0.0"), ("market.timer", "1.0.0")],
            100,
        );
        install(&core, "market.clock").unwrap();
        install(&core, "market.timer").unwrap();
    }
    let page = market_dir(&home).join("market.clock/ui/index.html");
    fs::write(&page, "<script>changed</script>").unwrap();

    let core = desk(&home, &web, &key);
    core.install_market_apps();
    assert!(
        app(&core, "market.clock").is_none(),
        "a changed folder is not loaded"
    );
    assert!(app(&core, "market.timer").is_some(), "an unchanged one is");
}

#[test]
fn a_signed_market_takes_none_of_the_desks_own_names() {
    let (home, web, key) = (home("signed-names"), Web::default(), Key::new());
    let core = desk(&home, &web, &key);
    publish(
        &web,
        &key,
        &[("endue.notes", "9.0.0"), ("desk.palette", "9.0.0")],
        100,
    );
    for id in ["endue.notes", "desk.palette"] {
        let refused = install(&core, id).unwrap_err();
        assert_eq!(
            refused.code,
            ErrorCode::PermissionDenied,
            "{id}: {}",
            refused.message
        );
        assert!(app(&core, id).is_none());
    }
}

//! An id under the desk's own names (`desk.`, `endue.`) never comes from a market (ADR 0843): the
//! endue index, a signed market and an unsigned one each refuse it, for the entry and every app its
//! pack brings, and the start leaves a market folder that names one where it is, uninstalled. A
//! `market.` id from the endue index still installs. The network is a map the test gives.

mod support;

use std::collections::BTreeMap;
use std::fs;
use std::io::Cursor;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::{Arc, Mutex};

use base64::Engine as _;
use desk_bridge::{BridgeError, ErrorCode};
use desk_core::{Core, SignedMarket, ThemeFetch};
use desk_update::verify::sha256_hex;
use serde_json::{Value, json};
use support::{app_manage, call, grant, home, roots};

const RUNTIME: &str = "desk";
const ENDUE: &str = "https://market.endue.test/market/";
const ENDUE_INDEX: &str = "https://market.endue.test/market/views/index.json";
const SIGNED: &str = "https://apps.market.test/";
const SIGNED_INDEX: &str = "https://apps.market.test/index.json";
const UNSIGNED_INDEX: &str = "https://market.acme.test/index.json";
const OWN: &str = "a name the desk keeps for its own apps";

#[derive(Clone, Default)]
struct Web(Arc<Mutex<BTreeMap<String, Vec<u8>>>>);

impl Web {
    fn put(&self, url: &str, bytes: Vec<u8>) {
        self.0.lock().unwrap().insert(url.to_owned(), bytes);
    }

    fn fetch(&self) -> Box<ThemeFetch> {
        let web = self.clone();
        Box::new(move |url: &str| {
            let page = web.0.lock().unwrap().get(url).cloned();
            page.ok_or_else(|| format!("{url} answered 404"))
        })
    }
}

/// The signed market's key, made for the test.
struct Key(minisign::KeyPair);

impl Key {
    fn new() -> Self {
        Self(minisign::KeyPair::generate_unencrypted_keypair().unwrap())
    }

    fn public(&self) -> String {
        let file = self.0.pk.to_box().unwrap().into_string();
        file.lines().nth(1).unwrap().to_owned()
    }

    fn sign(&self, bytes: &[u8], file: &str) -> Vec<u8> {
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

/// A desk reading one market index, with the endue prefix and the signed market of the test.
fn desk(home: &Path, web: &Web, key: &Key, index: &str) -> Core {
    let core = Core::new(roots(home))
        .with_app_store(home.join("data/apps.json"))
        .with_lock_file(home.join(".desk/apps.lock"))
        .with_themes_dir(home.join("data/themes"))
        .with_market_dir(market_dir(home))
        .with_endue_market(ENDUE)
        .with_signed_markets(vec![SignedMarket {
            prefix: SIGNED.to_owned(),
            keys: vec![key.public()],
        }])
        .with_app_market(None)
        .with_theme_fetch(web.fetch());
    grant(&core, RUNTIME, app_manage());
    for (key, value) in [
        ("market.indexes", json!([index])),
        ("theme.markets", json!([])),
        ("design.markets", json!([])),
    ] {
        let params = json!({ "key": key, "value": value });
        call(&core, RUNTIME, "settings.set", params).unwrap();
    }
    core
}

fn market_dir(home: &Path) -> PathBuf {
    home.join("data/apps")
}

fn view(id: &str) -> Value {
    json!({
        "id": id, "version": "1.0.0", "title": "Board",
        "requires": { "tasks": { "kinds": ["task"] } },
        "layout": { "type": "list", "binding": { "kinds": ["task"], "sources": ["$tasks"] } }
    })
}

/// A manifest of `kind` (`ui`, `view` or `pack`) and the files its bundle carries.
fn manifest(id: &str, kind: &str, nested: &[&str]) -> (Value, Value) {
    let mut manifest =
        json!({ "id": id, "name": id, "version": "1.0.0", "kind": kind, "permissions": [] });
    let b64 = |text: String| base64::engine::general_purpose::STANDARD.encode(text);
    let mut files = json!({});
    match kind {
        "ui" => {
            manifest["entry"] = json!("ui/index.html");
            files["ui/index.html"] = json!(b64(format!("<p>{id}</p>")));
        }
        "view" => manifest["view"] = view(id),
        _ => {
            manifest["pack"] = json!({ "services": ["dev"], "apps": nested });
            manifest["view"] = view(&format!("{id}.home"));
            for app in nested {
                let inner = json!({ "id": app, "version": "1.0.0", "kind": "view",
                    "permissions": [], "view": view(app) });
                files[format!("apps/{app}/app.json")] = json!(b64(inner.to_string()));
            }
        }
    }
    (manifest, files)
}

/// Publish `apps` (id, kind, the apps a pack brings) in `index`, signed when it is the signed one.
fn publish(web: &Web, key: &Key, index: &str, apps: &[(&str, &str, &[&str])]) {
    let mut entries = Vec::new();
    for (id, kind, nested) in apps {
        let (manifest, files) = manifest(id, kind, nested);
        let bundle = json!({ "format": "desk-app/1", "manifest": manifest, "files": files });
        let bytes = serde_json::to_vec(&bundle).unwrap();
        let url = format!("bundles/{}.desk-app", sha256_hex(&bytes));
        let listed = if *kind == "ui" { "app" } else { kind };
        entries.push(json!({
            "id": id, "kind": listed, "name": id, "version": "1.0.0", "publisher": "Test",
            "license": "MIT", "url": url, "sha256": sha256_hex(&bytes), "size": bytes.len(),
            "permissions": []
        }));
        let base = &index[..=index.rfind('/').unwrap()];
        web.put(&format!("{base}{url}"), bytes);
    }
    let body = json!({ "format": "desk-market-index/1", "entries": entries });
    let body = serde_json::to_vec(&body).unwrap();
    if index == SIGNED_INDEX {
        web.put(&format!("{index}.minisig"), key.sign(&body, "index.json"));
        let none = json!({ "format": "desk-market-withdrawn/1", "versions": [] });
        let none = serde_json::to_vec(&none).unwrap();
        let withdrawn = format!("{SIGNED}withdrawn.json");
        web.put(
            &format!("{withdrawn}.minisig"),
            key.sign(&none, "withdrawn.json"),
        );
        web.put(&withdrawn, none);
    }
    web.put(index, body);
}

fn install(core: &Core, id: &str) -> Result<Value, BridgeError> {
    let params = json!({ "id": id, "accept": [], "scope": app_manage() });
    call(core, RUNTIME, "app.install", params)
}

fn listed(core: &Core) -> Vec<String> {
    let apps = call(core, RUNTIME, "app.list", json!({ "scope": app_manage() })).unwrap();
    let apps = apps["apps"].as_array().cloned().unwrap_or_default();
    apps.iter()
        .filter_map(|a| a["id"].as_str().map(str::to_owned))
        .collect()
}

fn record(home: &Path, id: &str) -> PathBuf {
    market_dir(home).join(format!(".market/{id}.json"))
}

/// `id`'s install is refused as one of the desk's own names, and nothing of it is left behind.
fn refused_whole(core: &Core, home: &Path, id: &str, also: &[&str]) {
    let refused = install(core, id).unwrap_err();
    assert_eq!(
        refused.code,
        ErrorCode::PermissionDenied,
        "{id}: {refused:?}"
    );
    assert!(refused.message.contains(OWN), "{id}: {}", refused.message);
    for id in std::iter::once(&id).chain(also) {
        assert!(!market_dir(home).join(id).exists(), "{id} landed");
        assert!(!record(home, id).exists(), "{id} has a record");
        assert!(!listed(core).contains(&id.to_string()), "{id} is listed");
    }
}

/// Refuse `endue.database` (code) and `desk.board` (a view) from `index`.
fn no_desk_ids_from(tag: &str, index: &str, code: bool) {
    let (home, web, key) = (home(tag), Web::default(), Key::new());
    let core = desk(&home, &web, &key, index);
    let apps: &[(&str, &str, &[&str])] = &[
        ("endue.database", if code { "ui" } else { "view" }, &[]),
        ("desk.board", "view", &[]),
    ];
    publish(&web, &key, index, apps);
    refused_whole(&core, &home, "endue.database", &[]);
    refused_whole(&core, &home, "desk.board", &[]);
}

#[test]
fn the_endue_index_installs_no_desk_or_endue_id() {
    no_desk_ids_from("own-endue", ENDUE_INDEX, true);
}

#[test]
fn a_signed_market_installs_no_desk_or_endue_id() {
    no_desk_ids_from("own-signed", SIGNED_INDEX, true);
}

#[test]
fn an_unsigned_market_installs_no_desk_or_endue_id() {
    // Code from it is refused for being unverified before its name is read: a view reaches the name.
    no_desk_ids_from("own-unsigned", UNSIGNED_INDEX, false);
}

#[test]
fn a_pack_from_the_endue_index_that_brings_an_endue_app_is_refused_whole() {
    let (home, web, key) = (home("own-pack"), Web::default(), Key::new());
    let core = desk(&home, &web, &key, ENDUE_INDEX);
    let pack: &[(&str, &str, &[&str])] = &[("market.dev-pack", "pack", &["endue.docker"])];
    publish(&web, &key, ENDUE_INDEX, pack);
    refused_whole(&core, &home, "market.dev-pack", &["endue.docker"]);
}

#[test]
fn a_market_id_from_the_endue_index_still_installs() {
    let (home, web, key) = (home("own-market"), Web::default(), Key::new());
    let core = desk(&home, &web, &key, ENDUE_INDEX);
    publish(&web, &key, ENDUE_INDEX, &[("market.week", "view", &[])]);
    install(&core, "market.week").unwrap();
    assert!(market_dir(&home).join("market.week/app.json").is_file());
    assert!(record(&home, "market.week").is_file());
    assert!(listed(&core).contains(&"market.week".to_owned()));
}

/// The start's log, when this test binary runs one test of its own alone: the core's tests' child
/// variable, with this test's role.
const CHILD: &str = "DESK_CORE_TEST_CHILD";
const ROLE: &str = "market-desk-ids";

#[test]
fn the_start_skips_a_market_folder_that_names_an_endue_id_the_desk_does_not_hold() {
    if std::env::var(CHILD).as_deref() == Ok(ROLE) {
        return start_with_desk_ids();
    }
    let name = "the_start_skips_a_market_folder_that_names_an_endue_id_the_desk_does_not_hold";
    let run = Command::new(std::env::current_exe().unwrap())
        .args([name, "--nocapture", "--test-threads=1"])
        .env(CHILD, ROLE)
        .output()
        .unwrap();
    let (out, err) = (
        String::from_utf8_lossy(&run.stdout),
        String::from_utf8_lossy(&run.stderr),
    );
    assert!(run.status.success(), "{out}\n{err}");
    assert!(out.contains("1 passed"), "the start ran: {out}");
    for id in ["endue.database", "desk.board", "endue.notes"] {
        let line = err.lines().find(|l| l.contains(id) && l.contains(OWN));
        assert!(line.is_some(), "no line names {id} and why: {err}");
    }
    assert!(!err.contains("market.week is not installed"), "{err}");
}

/// A market folder and its record for `id` from `market`, as its install wrote them.
fn landed(home: &Path, id: &str, kind: &str, market: &str) {
    let folder = market_dir(home).join(id);
    let (manifest, files) = manifest(id, kind, &[]);
    fs::create_dir_all(&folder).unwrap();
    fs::write(folder.join("app.json"), manifest.to_string()).unwrap();
    for (path, b64) in files.as_object().unwrap() {
        let bytes = base64::engine::general_purpose::STANDARD
            .decode(b64.as_str().unwrap())
            .unwrap();
        fs::create_dir_all(folder.join(path).parent().unwrap()).unwrap();
        fs::write(folder.join(path), bytes).unwrap();
    }
    let kept = json!({
        "market": market, "url": format!("{market}{id}.desk-app"), "version": "1.0.0",
        "sha256": "0".repeat(64), "permissions": [], "folder": folder_hash(&folder)
    });
    fs::create_dir_all(market_dir(home).join(".market")).unwrap();
    fs::write(record(home, id), kept.to_string()).unwrap();
}

/// The folder hash an install records (ADR 0836): every file by relative path, length and bytes.
fn folder_hash(dir: &Path) -> String {
    let (mut folders, mut files) = (vec![dir.to_path_buf()], Vec::new());
    while let Some(folder) = folders.pop() {
        for entry in fs::read_dir(&folder).unwrap().flatten() {
            let path = entry.path();
            if path.is_dir() {
                folders.push(path);
            } else {
                files.push(path);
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
        all.extend_from_slice(&(bytes.len() as u64).to_le_bytes());
        all.extend_from_slice(&bytes);
    }
    sha256_hex(&all)
}

fn start_with_desk_ids() {
    let (home, web, key) = (home("own-start"), Web::default(), Key::new());
    landed(&home, "endue.database", "ui", ENDUE);
    landed(&home, "desk.board", "view", SIGNED);
    landed(&home, "endue.notes", "view", "https://market.acme.test/");
    landed(&home, "market.week", "view", ENDUE);
    let core = desk(&home, &web, &key, ENDUE_INDEX);
    assert!(
        !listed(&core).contains(&"endue.database".to_owned()),
        "no built-in holds it"
    );

    core.install_market_apps();
    let apps = listed(&core);
    for id in ["endue.database", "desk.board", "endue.notes"] {
        assert!(
            !apps.contains(&id.to_owned()),
            "{id} was installed: {apps:?}"
        );
        assert!(
            market_dir(&home).join(id).join("app.json").is_file(),
            "{id}'s folder"
        );
        assert!(record(&home, id).is_file(), "{id}'s record");
    }
    assert!(
        apps.contains(&"market.week".to_owned()),
        "a market. id loads: {apps:?}"
    );
}

//! Packs (ADR 0108): a data-only app of kind `pack` brings the apps nested in it (a connector,
//! a view) and installs, lists and removes them with it; an app it only names must be on the desk;
//! a pack installs from the market with what its nested apps ask, and nested code follows the
//! endue-index rule (ADR 0107). The network is a map the test gives.

mod support;

use std::collections::BTreeMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};

use base64::Engine as _;
use desk_bridge::{AppStatus, ErrorCode};
use desk_core::{Core, ThemeFetch};
use desk_update::verify::sha256_hex;
use serde_json::{Value, json};
use support::{app_manage, call, grant, home, roots};

const RUNTIME: &str = "desk";
const ACME: &str = "https://market.acme.test/index.json";
const ENDUE: &str = "https://market.endue.test/market/";

fn view(id: &str) -> Value {
    json!({
        "id": id, "version": "0.1.0", "title": "Board",
        "requires": { "tasks": { "kinds": ["task"] } },
        "layout": { "type": "list", "binding": { "kinds": ["task"], "sources": ["$tasks"] } }
    })
}

/// An http connector manifest, as a pack nests it.
fn connector(id: &str) -> Value {
    json!({
        "id": id, "version": "0.1.0", "kind": "connector",
        "permissions": [{ "permission": "net:fetch", "hosts": ["api.acme.test"] }],
        "connector": {
            "binding": "http", "auth": { "kind": "none" }, "sync": { "mode": "pull" },
            "resources": [{ "kind": "task" }],
            "http": {
                "baseUrl": "https://api.acme.test",
                "requests": [{ "path": "/tickets", "items": "", "map": "ticket" }],
                "maps": { "ticket": { "kind": "task", "fields": { "id": "/id", "title": "/title" } } }
            }
        }
    })
}

fn pack(id: &str, apps: &[&str]) -> Value {
    json!({
        "id": id, "name": "Acme", "version": "0.1.0", "kind": "pack",
        "pack": { "services": ["acme"], "apps": apps },
        "view": view(&format!("{id}.home"))
    })
}

/// A pack folder at `parent/<folder>` with `nested` app manifests under `apps/`.
fn pack_dir(parent: &Path, folder: &str, manifest: &Value, nested: &[Value]) -> PathBuf {
    let dir = parent.join(folder);
    fs::create_dir_all(&dir).unwrap();
    fs::write(dir.join("app.json"), manifest.to_string()).unwrap();
    for app in nested {
        let id = app["id"].as_str().unwrap();
        let sub = dir.join("apps").join(id);
        fs::create_dir_all(&sub).unwrap();
        fs::write(sub.join("app.json"), app.to_string()).unwrap();
    }
    dir
}

fn desk(home: &Path) -> Core {
    let core = Core::new(roots(home))
        .with_app_store(home.join("data/apps.json"))
        .with_lock_file(home.join(".desk/apps.lock"));
    grant(&core, RUNTIME, app_manage());
    grant(&core, RUNTIME, json!({ "permission": "view:manage" }));
    core
}

fn status(core: &Core, id: &str) -> Option<AppStatus> {
    core.apps()
        .into_iter()
        .find(|p| p.id == id)
        .map(|p| p.status)
}

fn views(core: &Core) -> Vec<String> {
    let listed = call(
        core,
        RUNTIME,
        "view.list",
        json!({ "scope": { "permission": "view:manage" } }),
    )
    .unwrap();
    let all = listed["views"].as_array().unwrap();
    all.iter()
        .map(|v| v["id"].as_str().unwrap().to_owned())
        .collect()
}

#[test]
fn a_pack_installs_the_apps_it_brings_and_its_views() {
    let home = home("pack-install");
    let core = desk(&home);
    let dir = pack_dir(
        &home.join("apps"),
        "acme",
        &pack("acme.pack", &["acme.tickets"]),
        &[connector("acme.tickets")],
    );
    let info = core.install_app(&dir, false);
    assert_eq!(info.status, AppStatus::Ready, "{:?}", info.error);
    assert_eq!(
        status(&core, "acme.tickets"),
        Some(AppStatus::Ready),
        "the nested connector comes with it"
    );
    assert!(
        views(&core).contains(&"acme.pack.home".to_owned()),
        "{:?}",
        views(&core)
    );
    let lock = fs::read_to_string(home.join(".desk/apps.lock")).unwrap();
    assert!(
        lock.contains("id: acme.pack") && lock.contains("id: acme.tickets"),
        "{lock}"
    );
}

#[test]
fn removing_a_pack_removes_what_it_brought() {
    let home = home("pack-remove");
    let core = desk(&home);
    let alone = home.join("apps/board");
    fs::create_dir_all(&alone).unwrap();
    let board = json!({ "id": "acme.board", "version": "0.1.0", "kind": "view", "view": view("acme.board") });
    fs::write(alone.join("app.json"), board.to_string()).unwrap();
    core.install_app(&alone, false);
    let manifest = pack("acme.pack", &["acme.tickets", "acme.board"]);
    let dir = pack_dir(
        &home.join("apps"),
        "acme",
        &manifest,
        &[connector("acme.tickets")],
    );
    core.install_app(&dir, false);
    assert_eq!(status(&core, "acme.pack"), Some(AppStatus::Ready));

    assert!(core.remove_app("acme.pack"));
    assert_eq!(status(&core, "acme.pack"), None);
    assert_eq!(
        status(&core, "acme.tickets"),
        None,
        "what it brought goes with it"
    );
    assert_eq!(
        status(&core, "acme.board"),
        Some(AppStatus::Ready),
        "what it only named stays"
    );
    assert!(!views(&core).contains(&"acme.pack.home".to_owned()));
    let lock = fs::read_to_string(home.join(".desk/apps.lock")).unwrap();
    assert!(!lock.contains("acme.tickets"), "{lock}");
}

#[test]
fn a_pack_names_only_apps_it_brings_or_the_desk_has() {
    let home = home("pack-missing");
    let core = desk(&home);
    let dir = pack_dir(
        &home.join("apps"),
        "acme",
        &pack("acme.pack", &["acme.tickets", "acme.gone"]),
        &[connector("acme.tickets")],
    );
    let info = core.install_app(&dir, false);
    assert_eq!(info.status, AppStatus::Failed);
    assert!(info.error.unwrap_or_default().contains("acme.gone"));
}

#[derive(Clone, Default)]
struct Web(Arc<Mutex<BTreeMap<String, Vec<u8>>>>);

impl Web {
    fn fetch(&self) -> Box<ThemeFetch> {
        let web = self.clone();
        Box::new(move |url: &str| {
            web.0
                .lock()
                .unwrap()
                .get(url)
                .cloned()
                .ok_or_else(|| format!("{url} answered 404"))
        })
    }
}

/// A .desk-app of a pack with `nested` apps as files under apps/<id>/.
fn pack_bundle(manifest: &Value, nested: &[Value]) -> Vec<u8> {
    let mut files = serde_json::Map::new();
    for app in nested {
        let path = format!("apps/{}/app.json", app["id"].as_str().unwrap());
        files.insert(
            path,
            json!(base64::engine::general_purpose::STANDARD.encode(app.to_string())),
        );
    }
    serde_json::to_vec(&json!({ "format": "desk-app/1", "manifest": manifest, "files": files }))
        .unwrap()
}

fn market_desk(home: &Path, web: &Web, bundle: &[u8], permissions: &Value) -> Core {
    let url = "https://market.acme.test/acme.desk-app";
    let entry = json!({
        "id": "acme.pack", "kind": "pack", "name": "Acme", "version": "0.1.0", "publisher": "Acme",
        "license": "CC0-1.0", "url": url, "sha256": sha256_hex(bundle), "size": bundle.len(),
        "permissions": permissions
    });
    web.0.lock().unwrap().insert(url.into(), bundle.to_vec());
    let index = json!({ "format": "desk-market-index/1", "entries": [entry] });
    web.0
        .lock()
        .unwrap()
        .insert(ACME.into(), serde_json::to_vec(&index).unwrap());
    let core = desk(home)
        .with_market_dir(home.join("data/apps"))
        .with_endue_market(ENDUE)
        .with_theme_fetch(web.fetch());
    for (key, value) in [
        ("market.indexes", json!([ACME])),
        ("theme.markets", json!([])),
        ("design.markets", json!([])),
    ] {
        call(
            &core,
            RUNTIME,
            "settings.set",
            json!({ "key": key, "value": value }),
        )
        .unwrap();
    }
    core
}

#[test]
fn a_pack_installs_from_the_market() {
    let home = home("pack-market");
    let web = Web::default();
    let asked = json!([{ "permission": "net:fetch", "hosts": ["api.acme.test"] }]);
    let bundle = pack_bundle(
        &pack("acme.pack", &["acme.tickets"]),
        &[connector("acme.tickets")],
    );
    let core = market_desk(&home, &web, &bundle, &asked);
    let install = |accept: Value| {
        call(
            &core,
            RUNTIME,
            "app.install",
            json!({ "id": "acme.pack", "accept": accept, "scope": app_manage() }),
        )
    };
    assert_eq!(
        install(json!([])).unwrap_err().code,
        ErrorCode::PermissionDenied,
        "its connector reaches a host"
    );
    let installed = install(asked.clone()).unwrap();
    assert_eq!(installed["app"]["id"], "acme.pack");
    assert_eq!(status(&core, "acme.tickets"), Some(AppStatus::Ready));

    let ui =
        json!({ "id": "acme.panel", "version": "0.1.0", "kind": "ui", "entry": "ui/index.html" });
    let coded = pack_bundle(&pack("acme.pack", &["acme.panel"]), &[ui]);
    let home = home_again("pack-market-code");
    let core = market_desk(&home, &Web::default(), &coded, &json!([]));
    let refused = call(
        &core,
        RUNTIME,
        "app.install",
        json!({ "id": "acme.pack", "accept": [], "scope": app_manage() }),
    )
    .unwrap_err();
    assert_eq!(refused.code, ErrorCode::PermissionDenied);
    assert!(
        refused.message.contains("not verified"),
        "{}",
        refused.message
    );
}

fn home_again(tag: &str) -> PathBuf {
    home(tag)
}

/// app.install of acme.pack from a market serving `bundle`.
fn install_pack_bundle(tag: &str, bundle: &[u8]) -> Result<Value, desk_bridge::BridgeError> {
    let home = home_again(tag);
    let core = market_desk(&home, &Web::default(), bundle, &json!([]));
    call(
        &core,
        RUNTIME,
        "app.install",
        json!({ "id": "acme.pack", "accept": [], "scope": app_manage() }),
    )
}

#[test]
fn a_market_pack_hides_no_app_from_its_check() {
    let ui =
        json!({ "id": "acme.panel", "version": "0.1.0", "kind": "ui", "entry": "ui/index.html" });
    let library = json!({ "id": "acme.lib", "version": "0.1.0", "kind": "library" });
    let nested_pack = pack("acme.inner", &[]);
    let encode =
        |value: &Value| json!(base64::engine::general_purpose::STANDARD.encode(value.to_string()));
    let manifest = pack("acme.pack", &[]);
    let with = |files: serde_json::Map<String, Value>| {
        serde_json::to_vec(&json!({ "format": "desk-app/1", "manifest": manifest, "files": files }))
            .unwrap()
    };
    let one = |path: &str, value: Value| {
        let mut files = serde_json::Map::new();
        files.insert(path.to_owned(), value);
        with(files)
    };
    for (tag, bundle) in [
        // Code under another spelling of the manifest's name, or deeper than one folder.
        ("pack-case", one("apps/acme.panel/App.json", encode(&ui))),
        (
            "pack-deep",
            one("apps/a/apps/acme.panel/app.json", encode(&ui)),
        ),
        // A manifest that does not read, a pack in the pack, a library's scripts.
        (
            "pack-unread",
            one("apps/acme.panel/app.json", json!("bm90IGpzb24=")),
        ),
        (
            "pack-nested",
            one("apps/acme.inner/app.json", encode(&nested_pack)),
        ),
        (
            "pack-library",
            one("apps/acme.lib/app.json", encode(&library)),
        ),
    ] {
        let refused = install_pack_bundle(tag, &bundle).unwrap_err();
        assert!(
            matches!(
                refused.code,
                ErrorCode::PermissionDenied | ErrorCode::InvalidParams
            ),
            "{tag}: {refused:?}"
        );
    }
}

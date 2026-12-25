//! Official apps of the kinds whose reader takes verified bytes (#1990, ADR 0935): a theme and a
//! design system, a connector the manifest drives (binding http or endue) and a pack without nested
//! apps install from the desk's own release list and pass the check at the next start; a connector
//! with code (wasm) and a pack with nested apps are refused before anything lands, and a start
//! leaves a kept one out. Keys are made for the run; the network is a map the test gives.

#[path = "common/official.rs"]
mod official;
#[path = "common/official_desk.rs"]
mod official_desk;
#[path = "common/official_start.rs"]
mod official_start;
mod support;

use std::fs;
use std::path::Path;

use desk_bridge::ErrorCode;
use official::*;
use official_desk::*;
use official_start::*;
use serde_json::{Value, json};

const THEME: &str = "endue.kind-theme";
const DESIGN: &str = "endue.kind-design";
const HTTP: &str = "endue.kind-http";
const ENDUE: &str = "endue.kind-endue";
const WASM: &str = "endue.kind-wasm";
const PACK: &str = "endue.kind-pack";
const FONT: &str = "fonts/dusk.woff2";

/// A theme with one font of its own.
fn theme() -> Vec<u8> {
    let manifest = json!({ "id": THEME, "name": "Dusk", "version": "1.0.0", "kind": "theme",
        "theme": { "author": "Team endue", "license": "Apache-2.0",
            "type": { "fonts": [{ "family": "Dusk Sans", "src": FONT }] },
            "dark": { "colors": { "primary": "#c6a15b" } } } });
    bundle(manifest, &[(FONT.to_owned(), "a font".to_owned())])
}

fn design() -> Vec<u8> {
    let manifest = json!({ "id": DESIGN, "name": "Tight", "version": "1.0.0",
        "kind": "design-system", "designSystem": { "components": { "button": { "shape": "sm" } } } });
    bundle(manifest, &[("README.md".to_owned(), "tight".to_owned())])
}

fn http_manifest(id: &str, version: &str) -> Value {
    json!({ "id": id, "name": "Tickets", "version": version, "kind": "connector",
        "permissions": asks(),
        "connector": { "binding": "http", "auth": { "kind": "none" }, "sync": { "mode": "pull" },
            "resources": [{ "kind": "task" }],
            "http": { "baseUrl": "https://api.example.test",
                "requests": [{ "path": "/tickets", "items": "", "map": "ticket" }],
                "maps": { "ticket": { "kind": "task",
                    "fields": { "id": "/id", "title": "/title" } } } } } })
}

fn http() -> Vec<u8> {
    bundle(http_manifest(HTTP, "1.0.0"), &[])
}

fn endue() -> Vec<u8> {
    let manifest = json!({ "id": ENDUE, "name": "Notes", "version": "1.0.0", "kind": "connector",
        "connector": { "binding": "endue", "auth": { "kind": "endue" },
            "resources": [{ "kind": "entry" }], "sync": { "mode": "pull", "intervalSeconds": 900 },
            "endue": { "tools": ["note_read"],
                "requests": [{ "tool": "note_read", "items": "/items", "map": "note" }],
                "maps": { "note": { "kind": "entry",
                    "fields": { "id": "/id", "title": "/title" } } } } } });
    bundle(manifest, &[])
}

/// A connector whose code the connector host reads from its folder.
fn wasm(id: &str, version: &str) -> Vec<u8> {
    let manifest = json!({ "id": id, "name": "Imports", "version": version, "kind": "connector",
        "entry": "connector.wasm", "permissions": asks(),
        "connector": { "binding": "wasm", "auth": { "kind": "none" },
            "resources": [{ "kind": "note" }], "sync": { "mode": "pull", "intervalSeconds": 300 } } });
    bundle(
        manifest,
        &[("connector.wasm".to_owned(), "\0asm".to_owned())],
    )
}

fn pack_manifest(version: &str) -> Value {
    json!({ "id": PACK, "name": "Tickets pack", "version": version, "kind": "pack",
        "pack": { "services": ["tickets"], "apps": [HTTP] } })
}

/// A pack that names the http connector and nests nothing.
fn pack() -> Vec<u8> {
    bundle(
        pack_manifest("1.0.0"),
        &[("README.md".to_owned(), "a pack".to_owned())],
    )
}

/// A pack whose nested app the registry would read from its folder.
fn nested_pack(version: &str) -> Vec<u8> {
    let inner = http_manifest("endue.kind-inner", "1.0.0").to_string();
    bundle(
        pack_manifest(version),
        &[("apps/inner/app.json".to_owned(), inner)],
    )
}

/// Publish the desk's list holding `apps`: (id, kind, permissions, bytes).
fn publish_apps(net: &Net, key: &UpdaterKey, apps: Vec<(&str, &str, Value, Vec<u8>)>) {
    let mut listed_apps = serde_json::Map::new();
    for (id, kind, permissions, bytes) in apps {
        let entry = listed(net, id, "1.0.0", kind, permissions, bytes);
        listed_apps.insert(id.to_owned(), entry);
    }
    publish(net, key, release(VERSION, Some(Value::Object(listed_apps))));
}

/// Whether `connector.list` answers `id`, asked as the runtime, which holds connector:manage.
fn listed_connector(core: &desk_core::Core, id: &str) -> bool {
    let manage = json!({ "permission": "connector:manage" });
    support::grant(core, RUNTIME, manage.clone());
    let listed =
        support::call(core, RUNTIME, "connector.list", json!({ "scope": manage })).unwrap();
    let all = listed["connectors"].as_array().unwrap();
    all.iter().any(|c| c["id"] == id)
}

fn ready_app(core: &desk_core::Core, id: &str) -> desk_bridge::AppInfo {
    let found = core.apps().into_iter().find(|p| p.id == id);
    let app = found.unwrap_or_else(|| panic!("{id} is not installed"));
    assert_eq!(app.status, desk_bridge::AppStatus::Ready, "{app:?}");
    app
}

#[test]
fn a_theme_and_a_design_system_install_from_the_list_are_always_on_and_load_at_start() {
    let (home, net, key) = (
        support::home("kinds-looks"),
        Net::default(),
        UpdaterKey::new(),
    );
    let core = official_desk(&home, &net, &key);
    let looks = vec![
        (THEME, "theme", json!([]), theme()),
        (DESIGN, "design-system", json!([]), design()),
    ];
    publish_apps(&net, &key, looks);
    let listed = list(&core);
    let kinds: Vec<(&str, &str)> = (listed["entries"].as_array().unwrap().iter())
        .filter(|e| e["market"] == list_url())
        .map(|e| {
            (
                e["entry"]["id"].as_str().unwrap(),
                e["entry"]["kind"].as_str().unwrap(),
            )
        })
        .collect();
    assert_eq!(
        kinds,
        [(DESIGN, "design-system"), (THEME, "theme")],
        "{listed}"
    );
    for id in [THEME, DESIGN] {
        install(&core, id, json!([]), None).unwrap();
        assert!(ready_app(&core, id).enabled, "{id} is always on");
    }
    assert_eq!(core.app_file(THEME, FONT).unwrap(), b"a font");
    let core = restart(&home, &net, &key);
    for id in [THEME, DESIGN] {
        assert!(core.passed_official_check(id), "{id}");
        assert!(ready_app(&core, id).enabled, "{id}");
    }
    assert_eq!(core.app_file(THEME, FONT).unwrap(), b"a font");
    fs::write(market_dir(&home).join(THEME).join(FONT), "another font").unwrap();
    assert!(
        core.app_file(THEME, FONT).is_err(),
        "a font changed on disk"
    );
}

#[test]
fn a_connector_the_manifest_drives_installs_and_one_with_code_is_refused() {
    let (home, net, key) = (
        support::home("kinds-connectors"),
        Net::default(),
        UpdaterKey::new(),
    );
    let core = official_desk(&home, &net, &key);
    let connectors = vec![
        (HTTP, "app", asks(), http()),
        (ENDUE, "app", json!([]), endue()),
        (WASM, "app", asks(), wasm(WASM, "1.0.0")),
    ];
    publish_apps(&net, &key, connectors);
    install(&core, HTTP, asks(), None).unwrap();
    install(&core, ENDUE, json!([]), None).unwrap();
    for id in [HTTP, ENDUE] {
        ready_app(&core, id);
        assert!(listed_connector(&core, id), "{id} is a connector");
    }
    let answer = install(&core, WASM, asks(), None);
    refused(answer, ErrorCode::InvalidParams, &[WASM, "wasm"], "wasm");
    assert_eq!(
        landed(&home),
        [ENDUE, HTTP],
        "the wasm connector lands nothing"
    );
    assert!(record(&home, WASM).is_none());
    let core = restart(&home, &net, &key);
    for id in [HTTP, ENDUE] {
        assert!(core.passed_official_check(id), "{id}");
        ready_app(&core, id);
        assert!(listed_connector(&core, id), "{id} is a connector again");
    }
    assert!(!listed_connector(&core, WASM));
    assert_eq!(json!(granted(&core, HTTP)), asks());
}

#[test]
fn a_pack_without_nested_apps_installs_and_one_with_them_is_refused() {
    let (home, net, key) = (
        support::home("kinds-packs"),
        Net::default(),
        UpdaterKey::new(),
    );
    let core = official_desk(&home, &net, &key);
    let apps = vec![
        (HTTP, "app", asks(), http()),
        (PACK, "pack", json!([]), pack()),
    ];
    publish_apps(&net, &key, apps);
    install(&core, HTTP, asks(), None).unwrap();
    install(&core, PACK, json!([]), None).unwrap();
    ready_app(&core, PACK);
    let core = restart(&home, &net, &key);
    assert!(core.passed_official_check(PACK));
    ready_app(&core, PACK);

    let (home, net, key) = (
        support::home("kinds-nested"),
        Net::default(),
        UpdaterKey::new(),
    );
    let core = official_desk(&home, &net, &key);
    let apps = vec![(PACK, "pack", json!([]), nested_pack("1.0.0"))];
    publish_apps(&net, &key, apps);
    let answer = install(&core, PACK, json!([]), None);
    refused(
        answer,
        ErrorCode::InvalidParams,
        &[PACK, "nested apps"],
        "nested",
    );
    assert!(landed(&home).is_empty() && record(&home, PACK).is_none());
}

#[test]
fn a_bundle_listed_as_another_kind_is_refused() {
    let page = app_bundle(THEME, "1.0.0", json!([]), 0);
    let cases = [
        ("theme as app", theme(), "app", "(theme)"),
        ("app as theme", page, "theme", "(theme)"),
        ("design as theme", design(), "theme", "(design-system)"),
    ];
    for (tag, bytes, kind, said) in cases {
        let (home, net, key) = (
            support::home("kinds-mislisted"),
            Net::default(),
            UpdaterKey::new(),
        );
        let core = official_desk(&home, &net, &key);
        let id = if tag.starts_with("design") {
            DESIGN
        } else {
            THEME
        };
        publish_apps(&net, &key, vec![(id, kind, json!([]), bytes)]);
        let answer = install(&core, id, json!([]), None);
        refused(answer, ErrorCode::InvalidParams, &[id, said], tag);
        assert!(landed(&home).is_empty(), "{tag}");
    }
}

/// Keep, as the list of the desk's own version, `id` at 1.0.0 of `kind` asking `asked` as `bytes`,
/// with the bundle in place: what an update could have left.
fn keep_instead(home: &Path, net: &Net, key: &UpdaterKey, kept: (&str, &str, Value, Vec<u8>)) {
    let (id, kind, asked, bytes) = kept;
    fs::write(bundle_path(home, id, &bytes), &bytes).unwrap();
    let entry = listed(net, id, "1.0.0", kind, asked, bytes);
    keep_list(home, key, VERSION, json!({ id: entry }));
    net.forget_requests();
}

#[test]
fn a_start_leaves_out_a_kept_connector_with_code_and_a_pack_with_nested_apps() {
    let (home, net, key) = (
        support::home("kinds-start-wasm"),
        Net::default(),
        UpdaterKey::new(),
    );
    let core = official_desk(&home, &net, &key);
    publish_apps(&net, &key, vec![(HTTP, "app", asks(), http())]);
    install(&core, HTTP, asks(), None).unwrap();
    keep_instead(
        &home,
        &net,
        &key,
        (HTTP, "app", asks(), wasm(HTTP, "1.0.0")),
    );
    let core = restart(&home, &net, &key);
    assert!(!core.apps().iter().any(|p| p.id == HTTP));
    assert!(!core.passed_official_check(HTTP));
    net.set_down(true);
    let said = problems_naming(&list(&core), HTTP);
    net.set_down(false);
    assert!(said.iter().any(|m| m.contains("wasm")), "{said:?}");

    let (home, net, key) = (
        support::home("kinds-start-nested"),
        Net::default(),
        UpdaterKey::new(),
    );
    let core = official_desk(&home, &net, &key);
    let apps = vec![
        (HTTP, "app", asks(), http()),
        (PACK, "pack", json!([]), pack()),
    ];
    publish_apps(&net, &key, apps);
    install(&core, HTTP, asks(), None).unwrap();
    install(&core, PACK, json!([]), None).unwrap();
    keep_instead(
        &home,
        &net,
        &key,
        (PACK, "pack", json!([]), nested_pack("1.0.0")),
    );
    let core = restart(&home, &net, &key);
    assert!(!core.passed_official_check(PACK));
    net.set_down(true);
    let said = problems_naming(&list(&core), PACK);
    net.set_down(false);
    assert!(said.iter().any(|m| m.contains("nested apps")), "{said:?}");
}

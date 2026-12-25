//! The sixteen official apps `scripts/release-apps.json` will name, as bundles built here from this
//! repository's app folders (#1825): every tracked file but tests and dot files, the folder's own
//! app.json as the manifest. For measuring the start's check; nothing here is a threshold.
#![allow(dead_code)]

use std::fs;
use std::path::Path;
use std::process::Command;
use std::time::Instant;

use base64::Engine as _;
use base64::engine::general_purpose::STANDARD;
use serde_json::{Map, Value, json};

use super::official::{ACME, MarketKey, Net, UpdaterKey, VERSION, listed, publish, release};
use super::official_desk::{desk, install, market_dir, official_desk};
use super::official_start::{bundles, bundles_dir, restart};
use super::support::home;

/// The folders under `apps/` of the sixteen apps.
pub const SIXTEEN: [&str; 16] = [
    "docker",
    "docker-studio",
    "database",
    "api-studio",
    "projects",
    "ports",
    "network",
    "traffic",
    "local-models",
    "knowledge",
    "screens",
    "android-emulator",
    "astronomy",
    "social-studio",
    "image-studio",
    "system-map",
];

/// Whether a tracked path of an app folder goes into its bundle: no dot file, no test.
fn shipped(path: &str) -> bool {
    let parts: Vec<&str> = path.split('/').collect();
    let test = |p: &&str| matches!(*p, "tests" | "test" | "node_modules") || p.starts_with('.');
    let name = parts.last().copied().unwrap_or_default();
    path != "app.json"
        && !parts.iter().any(test)
        && !name.contains(".test.")
        && !name.contains(".spec.")
}

/// The bundle of the app folder `apps/<folder>`: its id, its manifest and the bundle's bytes.
pub fn repo_bundle(folder: &str) -> (String, Value, Vec<u8>) {
    let root = Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("../../apps")
        .join(folder);
    let manifest: Value =
        serde_json::from_slice(&std::fs::read(root.join("app.json")).unwrap()).unwrap();
    let out = Command::new("git")
        .args(["ls-files", "-z", "."])
        .current_dir(&root)
        .output()
        .unwrap();
    let mut files = Map::new();
    for path in String::from_utf8(out.stdout).unwrap().split('\0') {
        if path.is_empty() || !shipped(path) {
            continue;
        }
        let bytes = std::fs::read(root.join(path)).unwrap();
        files.insert(path.to_owned(), json!(STANDARD.encode(bytes)));
    }
    let bundle = json!({ "format": "desk-app/1", "manifest": manifest, "files": files });
    let id = manifest["id"].as_str().unwrap().to_owned();
    (id, manifest, serde_json::to_vec(&bundle).unwrap())
}

/// The sixteen apps' list entries, their bundles on `net`; and each id with the permissions it asks.
pub fn sixteen(net: &Net) -> (Value, Vec<(String, Value)>) {
    let (mut apps, mut ids) = (Map::new(), Vec::new());
    for folder in SIXTEEN {
        let (id, manifest, bytes) = repo_bundle(folder);
        let version = manifest["version"].as_str().unwrap().to_owned();
        let asks = manifest.get("permissions").cloned().unwrap_or(json!([]));
        let kind = if manifest["kind"] == "pack" {
            "pack"
        } else {
            "app"
        };
        let entry = listed(net, &id, &version, kind, asks.clone(), bytes);
        apps.insert(id.clone(), entry);
        ids.push((id, asks));
    }
    (Value::Object(apps), ids)
}

/// Install the sixteen, then time five starts with the check, one without the official source
/// (each app left out unchecked) and the sixteen folders installed with no check at all.
pub fn measure() {
    let (home, net, key) = (home("start-sixteen"), Net::default(), UpdaterKey::new());
    let core = official_desk(&home, &net, &key);
    let (apps, ids) = sixteen(&net);
    publish(&net, &key, release(VERSION, Some(apps)));
    for (id, asks) in &ids {
        install(&core, id, asks.clone(), None).unwrap();
    }
    for round in 0..5 {
        let started = Instant::now();
        let core = restart(&home, &net, &key);
        let took = started.elapsed();
        let passed = ids.iter().filter(|(id, _)| core.passed_official_check(id));
        assert_eq!(passed.count(), 16);
        println!("round {round}: a start with sixteen official apps took {took:?}");
    }
    // The same data folder for a desk without the official source: the apps are left out unchecked.
    let started = Instant::now();
    let core = desk(&home, &net, None, &MarketKey::new(), json!([ACME]));
    core.install_market_apps();
    println!("without the check (left out): {:?}", started.elapsed());
    // The sixteen folders installed without any check: what the registry alone costs.
    let core = desk(&home, &net, None, &MarketKey::new(), json!([ACME]));
    let started = Instant::now();
    for (id, _) in &ids {
        core.install_app(&market_dir(&home).join(id), false);
    }
    println!("installed without the check: {:?}", started.elapsed());
    let kept: u64 = bundles(&home)
        .iter()
        .map(|n| fs::metadata(bundles_dir(&home).join(n)).unwrap().len())
        .sum();
    println!("{} bundles kept, {kept} bytes", bundles(&home).len());
}

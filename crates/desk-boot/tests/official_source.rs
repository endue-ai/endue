//! The official source a boot gives the core (#1828, ADR 0861): a desk with an updater lists and
//! installs the official apps of its own release with the updater's key, version, origin and
//! transport; one without lists none and asks nothing. The start keeps its order: built-ins, then
//! development apps, then the market folder with the official check, so a built-in wins over an
//! official folder of its id. The core is made over a temporary data folder with the boot's own
//! market step; keys are made for the run and the network is a map the test gives and counts.

#[path = "../../desk-core/tests/common/official.rs"]
mod official;

use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Arc;

use desk_boot::market::{install_apps, tell_held, with_markets};
use desk_bridge::{BridgeError, BridgeRequest, BridgeResponse, Permission};
use desk_core::{Core, Roots};
use desk_update::{Channel, Chosen, Config, Installer, Prefs, State, UpdateError, Updater};
use official::*;
use serde_json::{Value, json};

const RUNTIME: &str = "desk";

/// An installer that installs nothing: these desks never update.
struct Nothing;

impl Installer for Nothing {
    fn install(&self, _: &Chosen, _: &[u8]) -> Result<(), UpdateError> {
        Ok(())
    }
}

fn home(tag: &str) -> PathBuf {
    let dir = std::env::temp_dir().join(format!("desk-boot-official-{tag}-{}", std::process::id()));
    let _ = fs::remove_dir_all(&dir);
    fs::create_dir_all(&dir).unwrap();
    dir
}

/// The updater of a packaged desk at `VERSION` that updates from `origin` over `net`.
fn updater(home: &Path, net: &Net, key: &UpdaterKey, origin: &str) -> Updater {
    let config = Config {
        base: origin.to_owned(),
        pubkey: key.public(),
        version: VERSION.to_owned(),
        commit: None,
        targets: vec!["linux-x86_64".to_owned()],
        dir: home.join("data/updates"),
    };
    Updater::new(config, net.transport(), Arc::new(Nothing), Prefs::default()).unwrap()
}

/// A core over `home`'s data folder with the boot's markets and, with `updater`, its source; the
/// markets read the test's network, never endue's.
fn desk(home: &Path, net: &Net, updater: Option<&Updater>) -> Arc<Core> {
    let data = home.join("data");
    let core = Core::new(Roots {
        home: home.to_path_buf(),
    });
    let core = desk_boot::core_files::open(core, &data);
    let core = with_markets(core, &data, updater)
        .with_app_market(None)
        .with_theme_fetch(net.fetch());
    let core = Arc::new(core);
    let manage: Permission = serde_json::from_value(json!({ "permission": "app:manage" })).unwrap();
    core.grant(RUNTIME, manage);
    for key in ["market.indexes", "theme.markets", "design.markets"] {
        let params = json!({ "key": key, "value": [] });
        call(&core, "settings.set", params).unwrap();
    }
    core
}

/// The start's apps, as the boot installs them: the built-ins of `app_dirs` first.
fn start(core: &Arc<Core>, app_dirs: &[PathBuf]) {
    let lock = core.install_at_start(|core| install_apps(core, app_dirs, &[]));
    lock.join().unwrap();
}

fn call(core: &Core, method: &str, params: Value) -> Result<Value, BridgeError> {
    let request = json!({ "id": 1, "method": method, "params": params });
    let request: BridgeRequest = serde_json::from_value(request).unwrap();
    match core.handle(RUNTIME, request) {
        BridgeResponse::BridgeSuccess(ok) => Ok(ok.result),
        BridgeResponse::BridgeFailure(err) => Err(err.error),
    }
}

fn list(core: &Core) -> Value {
    let scope = json!({ "scope": { "permission": "app:manage" } });
    call(core, "market.list", scope).unwrap()
}

fn ids(listed: &Value) -> Vec<&str> {
    let entries = listed["entries"].as_array().unwrap();
    entries
        .iter()
        .map(|e| e["entry"]["id"].as_str().unwrap())
        .collect()
}

fn install(core: &Core, id: &str) -> Result<Value, BridgeError> {
    let params = json!({ "id": id, "accept": asks(), "scope": { "permission": "app:manage" } });
    call(core, "app.install", params)
}

#[test]
fn a_boot_with_an_updater_lists_the_release_s_apps() {
    let (home, net, key) = (home("with"), Net::default(), UpdaterKey::new());
    let core = desk(&home, &net, Some(&updater(&home, &net, &key, ORIGIN)));
    let url = publish_astro(&net, &key, "1.2.0");
    let listed = list(&core);
    assert_eq!(ids(&listed), [ASTRO], "{listed}");
    assert_eq!(listed["problems"], json!([]));
    let astro = &listed["entries"][0];
    assert_eq!(astro["verified"], true);
    assert_eq!(astro["market"], list_url());
    assert_eq!(astro["entry"]["url"], url);
    assert_eq!(install(&core, ASTRO).unwrap()["app"]["id"], ASTRO);
    assert_eq!(net.downloads(), [url]);
}

#[test]
fn a_boot_without_one_lists_none() {
    let (home, net, key) = (home("without"), Net::default(), UpdaterKey::new());
    let core = desk(&home, &net, None);
    publish_astro(&net, &key, "1.2.0");
    let listed = list(&core);
    assert!(ids(&listed).is_empty(), "{listed}");
    assert_eq!(listed["problems"], json!([]));
    assert!(install(&core, ASTRO).is_err());
    start(&core, &[]);
    assert!(net.requests().is_empty(), "{:?}", net.requests());
}

#[test]
fn the_start_checks_official_apps_after_built_ins() {
    let (home, net, key) = (home("order"), Net::default(), UpdaterKey::new());
    let updater = updater(&home, &net, &key, ORIGIN);
    publish_astro(&net, &key, "1.2.0");
    install(&desk(&home, &net, Some(&updater)), ASTRO).unwrap();
    net.forget_requests();
    // With no built-in of its id, the next start's check loads it from the kept list.
    let again = desk(&home, &net, Some(&updater));
    start(&again, &[]);
    assert!(again.passed_official_check(ASTRO));
    // A built-in of the same id installs first and wins: the official folder is not loaded.
    let builtins = home.join("builtins");
    let folder = builtins.join("astro");
    fs::create_dir_all(folder.join("ui")).unwrap();
    let declared = json!({ "id": ASTRO, "name": "Astro", "version": "0.1.0", "kind": "ui",
        "entry": "ui/index.html", "permissions": [] });
    fs::write(folder.join("app.json"), declared.to_string()).unwrap();
    fs::write(folder.join("ui/index.html"), "<p>built in</p>").unwrap();
    let later = desk(&home, &net, Some(&updater));
    start(&later, &[builtins]);
    let app = later.apps().into_iter().find(|a| a.id == ASTRO).unwrap();
    assert!(app.built_in, "{app:?}");
    assert_eq!(app.manifest.map(|m| m.version).as_deref(), Some("0.1.0"));
    assert!(Path::new(app.folder.as_deref().unwrap()).starts_with(&folder));
    assert!(!later.passed_official_check(ASTRO));
    assert!(net.requests().is_empty(), "{:?}", net.requests());
}

#[test]
fn a_loopback_origin_is_the_only_place_looked() {
    let (home, net, key) = (home("loopback"), Net::default(), UpdaterKey::new());
    let local = "http://127.0.0.1:8123/desk";
    let core = desk(&home, &net, Some(&updater(&home, &net, &key, local)));
    let bytes = app_bundle(ASTRO, "1.2.0", asks(), 0);
    let url = format!("{local}/apps/{ASTRO}.desk-app");
    let entry = json!({ "version": "1.2.0", "kind": "app", "name": "Astro", "url": url,
        "sha256": desk_update::verify::sha256_hex(&bytes), "size": bytes.len(),
        "permissions": asks() });
    net.put(&url, bytes);
    let list_at = format!("{local}/releases/{VERSION}/release.json");
    let document = release(VERSION, Some(json!({ ASTRO: entry })));
    // The same list where a packaged desk looks by default, which this one must not read.
    let tag = format!(
        "{}/download/v{VERSION}/release.json",
        desk_update::GITHUB_RELEASES
    );
    let bucket = format!(
        "{}/releases/{VERSION}/release.json",
        desk_update::RELEASE_BUCKET
    );
    for at in [&list_at, &tag, &bucket] {
        net.put(&format!("{at}.sig"), key.sign(&document));
        net.put(at, document.clone());
    }
    let listed = list(&core);
    assert_eq!(ids(&listed), [ASTRO], "{listed}");
    assert_eq!(listed["entries"][0]["market"], list_at);
    install(&core, ASTRO).unwrap();
    let asked = net.requests();
    assert_eq!(asked, [list_at.clone(), format!("{list_at}.sig"), url]);
    assert!(asked.iter().all(|u| u.starts_with(local)), "{asked:?}");
}

/// Publish `version` on the stable channel at `ORIGIN`: an artifact for Linux and a `release.json`
/// listing `apps`, signed by `key`.
fn publish_build(net: &Net, key: &UpdaterKey, version: &str, apps: Value) {
    let artifact = format!("endue Desk {version}\n").repeat(50).into_bytes();
    let artifact_url = format!("{ORIGIN}/releases/{version}/endue-desk_{version}.bin");
    let signature = String::from_utf8(key.sign_for(&artifact, version)).unwrap();
    let release = json!({
        "version": version,
        "platforms": { "linux-x86_64": { "url": artifact_url, "signature": signature } },
        "desk": { "commit": "c46d12b", "apps": apps, "artifacts": { "linux-x86_64": {
            "sha256": desk_update::verify::sha256_hex(&artifact), "size": artifact.len() } } }
    });
    net.put(&artifact_url, artifact);
    let release_path = format!("releases/{version}/release.json");
    let index = json!({ "channel": "stable", "serial": 1, "releases": [{ "version": version,
        "rollout": 100, "targets": ["linux-x86_64"], "release": release_path }] });
    for (path, document) in [
        (release_path.as_str(), release),
        ("channels/stable/index.json", index),
    ] {
        let bytes = serde_json::to_vec(&document).unwrap();
        let url = format!("{ORIGIN}/{path}");
        net.put(&format!("{url}.sig"), key.sign(&bytes));
        net.put(&url, bytes);
    }
}

#[test]
fn a_boot_with_an_updater_tells_it_what_the_desk_holds() {
    let (home, net, key) = (home("held"), Net::default(), UpdaterKey::new());
    let updater = updater(&home, &net, &key, ORIGIN);
    publish_astro(&net, &key, "1.2.0");
    install(&desk(&home, &net, Some(&updater)), ASTRO).unwrap();
    let core = desk(&home, &net, Some(&updater));
    start(&core, &[]);
    assert!(core.passed_official_check(ASTRO));
    tell_held(&core, Some(&updater));
    // The next build lists Astro 1.3.0: its bundle comes down with the build.
    let next = app_bundle(ASTRO, "1.3.0", asks(), 1);
    let digest = desk_update::verify::sha256_hex(&next);
    let entry = listed(&net, ASTRO, "1.3.0", "app", asks(), next);
    publish_build(&net, &key, "0.7.0", json!({ ASTRO: entry.clone() }));
    net.forget_requests();
    let ask = Prefs {
        channel: Channel::Stable,
        auto: false,
        check: true,
    };
    assert_eq!(updater.check_now(ask).state, State::Available);
    let status = updater.download_now().unwrap();
    assert_eq!(status.state, State::Staged, "{:?}", status.reason);
    assert!(
        net.downloads()
            .contains(&entry["url"].as_str().unwrap().to_owned())
    );
    let build = home.join("data/updates/0.7.0");
    assert!(
        build
            .join(format!("apps/{ASTRO}-{digest}.desk-app"))
            .is_file()
    );
    let held: Value = serde_json::from_slice(&fs::read(build.join("held.json")).unwrap()).unwrap();
    assert_eq!(held["apps"][0]["id"], ASTRO);
    assert_eq!(held["apps"][0]["permissions"], asks());
}

#[test]
fn the_start_takes_what_the_update_carried_before_the_market_folder_s_apps() {
    use desk_update::carry::{APPS, HELD, HeldList, LIST, LIST_PLACE, LIST_SIGNATURE};
    let (home, net, key) = (home("carried"), Net::default(), UpdaterKey::new());
    let updater = updater(&home, &net, &key, ORIGIN);
    // The build of `VERSION` carried Astro, which the desk held from its installer.
    let bytes = app_bundle(ASTRO, "1.2.0", asks(), 0);
    let digest = desk_update::verify::sha256_hex(&bytes);
    let entry = listed(&net, ASTRO, "1.2.0", "app", asks(), bytes.clone());
    let list = release(VERSION, Some(json!({ ASTRO: entry })));
    let build = home.join("data/updates").join(VERSION);
    fs::create_dir_all(build.join(APPS)).unwrap();
    fs::write(
        build.join(APPS).join(format!("{ASTRO}-{digest}.desk-app")),
        bytes,
    )
    .unwrap();
    fs::write(build.join(LIST_SIGNATURE), key.sign(&list)).unwrap();
    fs::write(build.join(LIST), list).unwrap();
    fs::write(build.join(LIST_PLACE), list_url()).unwrap();
    let held: desk_update::HeldApp =
        serde_json::from_value(json!({ "id": ASTRO, "permissions": asks() })).unwrap();
    let held = HeldList {
        version: VERSION.to_owned(),
        apps: vec![held],
    };
    fs::write(build.join(HELD), serde_json::to_vec(&held).unwrap()).unwrap();
    let core = desk(&home, &net, Some(&updater));
    start(&core, &[]);
    assert!(core.passed_official_check(ASTRO));
    assert!(net.requests().is_empty(), "{:?}", net.requests());
    assert!(!build.join(LIST).exists());
}

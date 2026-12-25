//! Where each installed app came from, and when and why its version came (#1974, ADR 0930):
//! app.list says `origin` for every app, and `installed { at, why }` for a market or official app
//! installed since the desk kept it (as app.install's `why` says, which only the runtime may say
//! eris or automatic, and `back` after app.go_back) and for a made app when it was saved. Keys are
//! made for the run; the network is a map the test gives, the clock is the test's.

#[path = "common/official.rs"]
mod official;
#[path = "common/official_desk.rs"]
mod official_desk;
mod support;

use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::{Duration, UNIX_EPOCH};

use desk_bridge::BridgeError;
use desk_core::Core;
use official::*;
use official_desk::*;
use serde_json::{Value, json};
use support::{Hand, app_manage, call, grant, home, install_hello_declaring};

const CLOCK: &str = "market.clock";
const DOCKER: &str = "endue.docker";
const START: u64 = 1_798_761_600;
const DAY: u64 = 24 * 60 * 60;

struct Desk {
    home: PathBuf,
    net: Net,
    updater: UpdaterKey,
    market: MarketKey,
    hand: Arc<Hand>,
    core: Core,
}

fn desk_of(tag: &str) -> Desk {
    let (home, net) = (home(tag), Net::default());
    let (updater, market) = (UpdaterKey::new(), MarketKey::new());
    let hand = Arc::new(Hand::new(UNIX_EPOCH + Duration::from_secs(START)));
    let core = bare(&home, &net, Some((&updater, VERSION)), &market).with_clock(hand.clone());
    let core = ready(core, json!([SIGNED_INDEX]));
    Desk {
        home,
        net,
        updater,
        market,
        hand,
        core,
    }
}

/// The signed market lists Clock at `version`, asking nothing.
fn offer(desk: &Desk, version: &str) {
    let bytes = app_bundle(CLOCK, version, json!([]), 0);
    let url = format!("{SIGNED}{CLOCK}-{version}.desk-app");
    let mut entry = market_entry(CLOCK, "app", &url, &bytes, json!([]));
    entry["version"] = json!(version);
    desk.net.put(&url, bytes);
    publish_signed(&desk.net, &desk.market, json!([entry]));
}

/// The release lists Docker, asking nothing.
fn release_docker(desk: &Desk) {
    let docker = app_bundle(DOCKER, "1.0.0", json!([]), 0);
    let docker = listed(&desk.net, DOCKER, "1.0.0", "app", json!([]), docker);
    let list = release(VERSION, Some(json!({ DOCKER: docker })));
    publish(&desk.net, &desk.updater, list);
}

fn install_as(
    core: &Core,
    caller: &str,
    id: &str,
    market: Option<&str>,
    why: Option<&str>,
) -> Result<Value, BridgeError> {
    let mut params = json!({ "id": id, "accept": [], "scope": app_manage() });
    if let Some(market) = market {
        params["market"] = json!(market);
    }
    if let Some(why) = why {
        params["why"] = json!(why);
    }
    call(core, caller, "app.install", params)
}

/// `id`'s state in market.list, which reads the market again.
fn state_of(core: &Core, id: &str) -> Value {
    let entries = list(core)["entries"]
        .as_array()
        .cloned()
        .unwrap_or_default();
    let found = entries.into_iter().find(|e| e["entry"]["id"] == id);
    found.map_or(Value::Null, |e| e["state"].clone())
}

/// `id` as app.list says it.
fn about(core: &Core, id: &str) -> Value {
    let listed = call(core, RUNTIME, "app.list", json!({ "scope": app_manage() })).unwrap();
    let apps = listed["apps"].as_array().cloned().unwrap_or_default();
    apps.into_iter()
        .find(|a| a["id"] == id)
        .unwrap_or_else(|| panic!("{id} is not listed: {listed}"))
}

/// A folder holding a UI app `id`, as an installer or a development folder has it.
fn app_folder(dir: &Path, id: &str) -> PathBuf {
    fs::create_dir_all(dir).unwrap();
    let manifest = json!({ "id": id, "version": "0.3.0", "kind": "ui", "entry": "index.html" });
    fs::write(dir.join("app.json"), manifest.to_string()).unwrap();
    fs::write(dir.join("index.html"), "<p>app</p>").unwrap();
    dir.to_path_buf()
}

fn save(core: &Core, id: &str, temporary: bool) {
    let manifest = json!({
        "id": id, "name": "Timer", "version": "0.1.0", "kind": "ui", "entry": "index.html",
        "surfaces": [{ "id": "main", "title": "Timer", "placement": "center" }]
    });
    let files = json!([{ "path": "index.html", "text": "<!doctype html><p>timer</p>" }]);
    let mut params = json!({ "manifest": manifest, "files": files, "scope": app_manage() });
    if temporary {
        params["temporary"] = json!(true);
    }
    call(core, RUNTIME, "app.save", params).unwrap();
}

#[test]
fn a_market_app_says_where_it_came_from_and_when_the_person_installed_it() {
    let desk = desk_of("origin-market");
    offer(&desk, "1.0.0");
    install_as(&desk.core, RUNTIME, CLOCK, Some(SIGNED_INDEX), None).unwrap();
    let clock = about(&desk.core, CLOCK);
    assert_eq!(clock["origin"], "market", "{clock}");
    assert_eq!(
        clock["installed"],
        json!({ "at": "2027-01-01T00:00:00Z", "why": "person" }),
        "{clock}"
    );
}

#[test]
fn an_update_says_why_and_when_it_came_and_going_back_says_back() {
    let desk = desk_of("origin-update");
    offer(&desk, "1.0.0");
    install_as(&desk.core, RUNTIME, CLOCK, Some(SIGNED_INDEX), None).unwrap();
    desk.hand.set(DAY);
    offer(&desk, "1.1.0");
    assert_eq!(state_of(&desk.core, CLOCK), "update");
    let why = Some("automatic");
    install_as(&desk.core, RUNTIME, CLOCK, Some(SIGNED_INDEX), why).unwrap();
    let clock = about(&desk.core, CLOCK);
    assert_eq!(clock["manifest"]["version"], "1.1.0");
    assert_eq!(
        clock["installed"],
        json!({ "at": "2027-01-02T00:00:00Z", "why": "automatic" }),
        "{clock}"
    );
    desk.hand.set(2 * DAY);
    let params = json!({ "app": CLOCK, "scope": app_manage() });
    call(&desk.core, RUNTIME, "app.go_back", params).unwrap();
    let clock = about(&desk.core, CLOCK);
    assert_eq!(clock["manifest"]["version"], "1.0.0");
    assert_eq!(
        clock["installed"],
        json!({ "at": "2027-01-03T00:00:00Z", "why": "back" }),
        "{clock}"
    );
}

#[test]
fn an_official_app_eris_installed_says_official_and_eris() {
    let desk = desk_of("origin-official");
    release_docker(&desk);
    install_as(&desk.core, RUNTIME, DOCKER, None, Some("eris")).unwrap();
    let docker = about(&desk.core, DOCKER);
    assert_eq!(docker["origin"], "official", "{docker}");
    assert_eq!(docker["installed"]["why"], "eris", "{docker}");
    assert_eq!(
        docker["installed"]["at"], "2027-01-01T00:00:00Z",
        "{docker}"
    );
}

#[test]
fn only_the_runtime_says_eris_or_automatic() {
    let desk = desk_of("origin-caller");
    install_hello_declaring(
        &desk.core,
        &desk.home,
        json!([{ "permission": "app:manage" }]),
    );
    grant(&desk.core, "example.hello", app_manage());
    offer(&desk, "1.0.0");
    let why = Some("automatic");
    install_as(&desk.core, "example.hello", CLOCK, Some(SIGNED_INDEX), why).unwrap();
    assert_eq!(about(&desk.core, CLOCK)["installed"]["why"], "person");
    // The app that asked is from a folder of its own: a development folder.
    assert_eq!(about(&desk.core, "example.hello")["origin"], "developer");
    assert!(
        about(&desk.core, "example.hello")
            .get("installed")
            .is_none()
    );
}

#[test]
fn the_installer_s_app_is_base_and_says_no_install() {
    let desk = desk_of("origin-base");
    let dir = app_folder(&desk.home.join("installer/apps/compass"), "endue.compass");
    desk.core.install_app(&dir, true);
    let compass = about(&desk.core, "endue.compass");
    assert_eq!(compass["origin"], "base", "{compass}");
    assert!(compass.get("installed").is_none(), "{compass}");
}

#[test]
fn a_made_app_says_made_and_when_it_was_saved_temporary_too() {
    let desk = desk_of("origin-made");
    save(&desk.core, "local.timer", false);
    save(&desk.core, "local.draft", true);
    for id in ["local.timer", "local.draft"] {
        let made = about(&desk.core, id);
        assert_eq!(made["origin"], "made", "{made}");
        let at = made["installed"]["at"].as_str().unwrap_or_default();
        assert!(at.ends_with('Z') && at.len() == 20, "{made}");
        assert!(made["installed"].get("why").is_none(), "{made}");
    }
}

#[test]
fn a_pack_s_nested_app_is_a_market_one() {
    let desk = desk_of("origin-nested");
    let nested = market_dir(&desk.home).join("acme.pack/apps/nested");
    let dir = app_folder(&nested, "acme.nested");
    desk.core.install_app(&dir, false);
    let app = about(&desk.core, "acme.nested");
    assert_eq!(app["origin"], "market", "{app}");
    assert!(
        app.get("installed").is_none(),
        "no record of its own: {app}"
    );
}

#[test]
fn a_record_from_before_the_desk_kept_the_date_says_none() {
    let desk = desk_of("origin-old");
    offer(&desk, "1.0.0");
    install_as(&desk.core, RUNTIME, CLOCK, Some(SIGNED_INDEX), None).unwrap();
    let file = market_dir(&desk.home).join(format!(".market/{CLOCK}.json"));
    let mut kept: Value = serde_json::from_slice(&fs::read(&file).unwrap()).unwrap();
    let fields = kept.as_object_mut().unwrap();
    assert!(
        fields.remove("at").is_some() && fields.remove("why").is_some(),
        "{kept}"
    );
    fs::write(&file, kept.to_string()).unwrap();
    let clock = about(&desk.core, CLOCK);
    assert_eq!(clock["origin"], "market", "{clock}");
    assert!(clock.get("installed").is_none(), "{clock}");
}

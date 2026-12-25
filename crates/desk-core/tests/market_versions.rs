//! Which version of a market entry a desk offers (#1940, ADR 0910): a market's entry older than the
//! copy installed is not an update and app.install refuses it; an official app follows its release's
//! list even down; an entry whose `engines.desk` asks for a later endue carries the version it needs
//! and is not installed. Release candidates and canaries meet a floor as the release they lead to, and
//! a development build meets every floor. Keys are made for the run; the network is a map the test
//! gives.

#[path = "common/official.rs"]
mod official;
#[path = "common/official_desk.rs"]
mod official_desk;
mod support;

use std::fs;
use std::path::Path;

use desk_bridge::ErrorCode;
use desk_core::Core;
use official::*;
use official_desk::*;
use serde_json::{Value, json};
use support::home;

/// A signed market's code app.
const TRACKER: &str = "acme.tracker";

/// The listing `market.list` answered for `id`.
fn listing(core: &Core, id: &str) -> Value {
    let listed = list(core);
    let entries = listed["entries"].as_array().unwrap();
    let found = entries.iter().find(|e| e["entry"]["id"] == id);
    found
        .cloned()
        .unwrap_or_else(|| panic!("{id} is not listed: {listed}"))
}

/// The signed market listing the tracker at `version`, asking `engines` when given; its bundle goes
/// on the network at a URL of its own.
fn offer(net: &Net, key: &MarketKey, version: &str, engines: Option<&str>) {
    let bytes = app_bundle(TRACKER, version, json!([]), 0);
    let url = format!("https://apps.market.test/tracker-{version}.desk-app");
    let mut entry = market_entry(TRACKER, "app", &url, &bytes, json!([]));
    entry["version"] = json!(version);
    if let Some(floor) = engines {
        entry["engines"] = json!({ "desk": floor });
    }
    net.put(&url, bytes);
    publish_signed(net, key, json!([entry]));
}

/// A desk at `version` (none: never told, a development build) reading only the signed market.
fn desk_at_version(home: &Path, net: &Net, key: &MarketKey, version: Option<&str>) -> Core {
    let mut core = bare(home, net, None, key);
    if let Some(version) = version {
        core = core.with_build(version, None);
    }
    ready(core, json!([SIGNED_INDEX]))
}

/// The state, the installed version and the needed version `market.list` says for the tracker.
fn stands(core: &Core) -> (String, Option<String>, Option<String>) {
    let tracker = listing(core, TRACKER);
    let text = |key: &str| tracker[key].as_str().map(str::to_owned);
    (text("state").unwrap(), text("installed"), text("needs"))
}

fn some(text: &str) -> Option<String> {
    Some(text.to_owned())
}

/// The version the tracker's landed manifest says.
fn landed_version(home: &Path) -> String {
    let manifest = market_dir(home).join(TRACKER).join("app.json");
    let manifest: Value = serde_json::from_slice(&fs::read(manifest).unwrap()).unwrap();
    manifest["version"].as_str().unwrap().to_owned()
}

#[test]
fn a_market_entry_older_than_the_installed_copy_is_not_an_update() {
    let (home, net, key) = (home("versions-older"), Net::default(), MarketKey::new());
    let core = desk_at_version(&home, &net, &key, Some("0.6.0"));
    offer(&net, &key, "1.3.0", None);
    install(&core, TRACKER, json!([]), None).unwrap();
    for older in ["1.2.0", "1.3.0-beta.1", "0.9.9"] {
        offer(&net, &key, older, None);
        let (state, installed, needs) = stands(&core);
        assert_eq!(
            (state.as_str(), installed, needs),
            ("installed", some("1.3.0"), None),
            "{older}"
        );
        let answer = install(&core, TRACKER, json!([]), None);
        refused(
            answer,
            ErrorCode::AlreadyExists,
            &[TRACKER, "1.3.0", older],
            older,
        );
        assert_eq!(installed_version(&core), "1.3.0", "{older}");
        assert_eq!(landed_version(&home), "1.3.0", "{older}");
    }
    offer(&net, &key, "1.4.0", None);
    assert_eq!(stands(&core), ("update".to_owned(), some("1.3.0"), None));
    install(&core, TRACKER, json!([]), None).unwrap();
    assert_eq!(installed_version(&core), "1.4.0");
    assert_eq!(stands(&core), ("installed".to_owned(), some("1.4.0"), None));
}

fn installed_version(core: &Core) -> String {
    installed(core, TRACKER).unwrap()
}

#[test]
fn an_official_app_follows_its_list_even_to_a_lower_version() {
    let (home, net, key) = (home("versions-official"), Net::default(), UpdaterKey::new());
    let core = official_desk(&home, &net, &key);
    publish_astro(&net, &key, "1.3.0");
    install(&core, ASTRO, asks(), None).unwrap();
    fs::remove_dir_all(kept_dir(&home)).unwrap();
    publish_astro(&net, &key, "1.2.0");
    let astro = listing(&core, ASTRO);
    assert_eq!(astro["state"], "update", "{astro}");
    assert_eq!(astro["installed"], "1.3.0", "{astro}");
    assert!(astro.get("needs").is_none(), "{astro}");
    install(&core, ASTRO, asks(), None).unwrap();
    assert_eq!(installed(&core, ASTRO).as_deref(), Some("1.2.0"));
    assert_eq!(listing(&core, ASTRO)["state"], "installed");
}

#[test]
fn a_desk_older_than_engines_desk_neither_offers_nor_installs_and_names_the_version() {
    let (home, net, key) = (home("versions-needs"), Net::default(), MarketKey::new());
    let core = desk_at_version(&home, &net, &key, Some("0.6.0"));
    offer(&net, &key, "1.0.0", Some(">=0.7.0"));
    assert_eq!(stands(&core), ("available".to_owned(), None, some("0.7.0")));
    let answer = install(&core, TRACKER, json!([]), None);
    refused(
        answer,
        ErrorCode::Unsupported,
        &[TRACKER, "0.7.0", "0.6.0"],
        "too old",
    );
    assert_eq!(landed(&home), Vec::<String>::new(), "no folder lands");
    assert_eq!(record(&home, TRACKER), None, "no record is kept");
    let bundles = net
        .fetched()
        .into_iter()
        .filter(|url| url.ends_with(".desk-app"));
    assert_eq!(bundles.count(), 0, "no bundle is fetched");
    for floor in [">=0.6.0", ">=0.5.9", ">=0.0.0"] {
        offer(&net, &key, "1.0.0", Some(floor));
        assert_eq!(stands(&core).2, None, "{floor}");
    }
    install(&core, TRACKER, json!([]), None).unwrap();
    assert_eq!(installed_version(&core), "1.0.0");
}

#[test]
fn an_update_that_needs_a_later_desk_keeps_the_installed_copy() {
    let (home, net, key) = (
        home("versions-needs-update"),
        Net::default(),
        MarketKey::new(),
    );
    let core = desk_at_version(&home, &net, &key, Some("0.6.0"));
    offer(&net, &key, "1.0.0", None);
    install(&core, TRACKER, json!([]), None).unwrap();
    offer(&net, &key, "1.1.0", Some(">=0.7.0"));
    assert_eq!(
        stands(&core),
        ("update".to_owned(), some("1.0.0"), some("0.7.0"))
    );
    // Nor does it install by itself (ADR 0914).
    let listed = listing(&core, TRACKER);
    assert!(listed.get("automatic").is_none(), "{listed}");
    let answer = install(&core, TRACKER, json!([]), None);
    refused(
        answer,
        ErrorCode::Unsupported,
        &["0.7.0", "0.6.0"],
        "update too new",
    );
    assert_eq!(installed_version(&core), "1.0.0");
    assert_eq!(landed_version(&home), "1.0.0");
}

#[test]
fn candidates_and_canaries_meet_a_floor_as_their_release_and_development_builds_meet_every_floor() {
    let cases: [(Option<&str>, &str, Option<&str>); 9] = [
        (Some("0.7.0-rc.3"), ">=0.7.0", None),
        (Some("0.7.0-pre.140"), ">=0.7.0", None),
        (Some("0.7.0-rc.3"), ">=0.7.1", Some("0.7.1")),
        (Some("0.7.0-pre.140"), ">=0.8.0", Some("0.8.0")),
        (Some("v0.7.0"), ">=0.7.0", None),
        (Some("0.7.0+build.5"), ">=0.7.0", None),
        (None, ">=99.0.0", None),
        (Some("0.0.0"), ">=99.0.0", None),
        (Some("local"), ">=99.0.0", None),
    ];
    for (at, (version, floor, needs)) in cases.into_iter().enumerate() {
        let tag = format!("{version:?} {floor}");
        let (home, net, key) = (
            home(&format!("versions-build-{at}")),
            Net::default(),
            MarketKey::new(),
        );
        let core = desk_at_version(&home, &net, &key, version);
        offer(&net, &key, "1.0.0", Some(floor));
        assert_eq!(stands(&core).2.as_deref(), needs, "{tag}");
        let answer = install(&core, TRACKER, json!([]), None);
        assert_eq!(answer.is_ok(), needs.is_none(), "{tag}: {answer:?}");
    }
}

/// A theme market of the test, and the theme it lists.
const THEMES: &str = "https://themes.market.test/index.json";
const DUSK: &str = "market.dusk";

/// The theme market listing the dusk theme at `version`, with its own colour so each version's
/// bytes differ.
fn offer_theme(net: &Net, version: &str) {
    let primary = format!("#8a4b{}", &version.replace('.', "")[..2]);
    let manifest = json!({
        "id": DUSK, "name": "dusk", "version": version, "kind": "theme",
        "theme": {
            "author": "Team endue", "license": "CC0-1.0",
            "light": { "colors": { "background": "#f7f3ea", "primary": primary } },
            "dark": { "colors": { "background": "#15130f", "primary": primary } }
        }
    });
    let bundle = json!({ "format": "desk-theme/1", "manifest": manifest, "files": {} });
    let bytes = serde_json::to_vec_pretty(&bundle).unwrap();
    let url = format!("https://themes.market.test/dusk-{version}.desk-theme");
    let listed = json!({
        "id": DUSK, "name": "dusk", "version": version, "author": "Team endue",
        "license": "CC0-1.0", "preview": ["#f7f3ea", "#8a4b2a"], "url": url,
        "sha256": desk_update::verify::sha256_hex(&bytes), "size": bytes.len()
    });
    let index = json!({ "format": "desk-theme-index/1", "themes": [listed] });
    net.put(&url, bytes);
    net.put(THEMES, serde_json::to_vec(&index).unwrap());
}

/// theme.market.list's state and installed version for the dusk theme.
fn theme_stands(core: &Core) -> (String, Option<String>) {
    let scope = json!({ "scope": { "permission": "theme:manage" } });
    let listed = support::call(core, RUNTIME, "theme.market.list", scope).unwrap();
    let themes = listed["themes"].as_array().unwrap();
    let dusk = themes.iter().find(|t| t["theme"]["id"] == DUSK).unwrap();
    let text = |key: &str| dusk[key].as_str().map(str::to_owned);
    (text("state").unwrap(), text("installed"))
}

#[test]
fn a_theme_markets_older_version_is_no_update_either() {
    let (home, net, key) = (home("versions-theme"), Net::default(), MarketKey::new());
    let core = desk_at_version(&home, &net, &key, Some("0.6.0"));
    support::grant(&core, RUNTIME, json!({ "permission": "theme:manage" }));
    let params = json!({ "key": "theme.markets", "value": [THEMES] });
    support::call(&core, RUNTIME, "settings.set", params).unwrap();
    offer_theme(&net, "1.1.0");
    install(&core, DUSK, json!([]), None).unwrap();
    assert_eq!(installed(&core, DUSK).as_deref(), Some("1.1.0"));
    offer_theme(&net, "1.0.0");
    assert_eq!(theme_stands(&core), ("installed".to_owned(), some("1.1.0")));
    assert_eq!(listing(&core, DUSK)["state"], "installed");
    let answer = install(&core, DUSK, json!([]), None);
    refused(
        answer,
        ErrorCode::AlreadyExists,
        &[DUSK, "1.1.0", "1.0.0"],
        "older theme",
    );
    assert_eq!(installed(&core, DUSK).as_deref(), Some("1.1.0"));
    offer_theme(&net, "1.2.0");
    assert_eq!(theme_stands(&core), ("update".to_owned(), some("1.1.0")));
    install(&core, DUSK, json!([]), None).unwrap();
    assert_eq!(installed(&core, DUSK).as_deref(), Some("1.2.0"));
}

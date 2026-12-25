//! Who stands behind a market entry, and the bundle an install takes (#1835, ADR 0863): market.list
//! says `signer: "release"` for the desk's own release list, checked with the updater key, and
//! `signer: "market"` for a signed market, checked with its key; the endue index and any other index
//! name none. Only the release list puts an app in a bundle group. app.install with `sha256` takes
//! only the bundle the person reviewed: another one is refused before anything is downloaded,
//! landed, recorded or granted. Keys are made for the run; the network is a map the test gives.

#[path = "common/official.rs"]
mod official;
#[path = "common/official_desk.rs"]
mod official_desk;
mod support;

use desk_bridge::{BridgeError, ErrorCode};
use desk_core::Core;
use desk_update::verify::sha256_hex;
use official::*;
use official_desk::*;
use serde_json::{Value, json};
use support::{app_manage, call, home};

/// The endue index of these desks (`with_endue_market` in `official_desk`).
const ENDUE_INDEX: &str = "https://market.endue.test/market/index.json";
/// A signed market's code app.
const TRACKER: &str = "acme.tracker";
const TRACKER_URL: &str = "https://apps.market.test/tracker.desk-app";

/// The listing `market.list` answered for `id`.
fn listing<'a>(listed: &'a Value, id: &str) -> &'a Value {
    let entries = listed["entries"].as_array().unwrap();
    let found = entries.iter().find(|e| e["entry"]["id"] == id);
    found.unwrap_or_else(|| panic!("{id} is not listed: {listed}"))
}

/// app.install of `id` from the first market that lists it, pinned to `sha256`.
fn install_pinned(
    core: &Core,
    id: &str,
    accept: Value,
    sha256: &str,
) -> Result<Value, BridgeError> {
    let params = json!({ "id": id, "accept": accept, "sha256": sha256, "scope": app_manage() });
    call(core, RUNTIME, "app.install", params)
}

/// The tracker's bundle, its entry in a signed market's index, and the bundle on the network.
fn tracker(net: &Net) -> (Vec<u8>, Value) {
    let bytes = app_bundle(TRACKER, "1.0.0", json!([]), 0);
    let entry = market_entry(TRACKER, "app", TRACKER_URL, &bytes, json!([]));
    net.put(TRACKER_URL, bytes.clone());
    (bytes, entry)
}

/// A desk reading only the signed market, with no official source.
fn signed_desk(home: &std::path::Path, net: &Net, key: &MarketKey) -> Core {
    desk(home, net, None, key, json!([SIGNED_INDEX]))
}

/// Nothing of `id` is on the desk: no folder, no record, no grant, no app.
fn nothing_of(core: &Core, home: &std::path::Path, id: &str) {
    assert_eq!(landed(home), Vec::<String>::new(), "no folder lands");
    assert_eq!(record(home, id), None, "no record is kept");
    assert_eq!(granted(core, id), Vec::<Value>::new(), "nothing is granted");
    assert_eq!(installed(core, id), None, "no app is installed");
}

#[test]
fn an_official_entry_says_the_release_signed_it_and_names_its_groups() {
    let (home, net, key) = (home("signer-release"), Net::default(), UpdaterKey::new());
    let core = official_desk(&home, &net, &key);
    let bytes = app_bundle(ASTRO, "1.2.0", asks(), 0);
    let mut entry = listed(&net, ASTRO, "1.2.0", "app", asks(), bytes);
    entry["groups"] = json!(["dev-tools"]);
    publish(&net, &key, release(VERSION, Some(json!({ ASTRO: entry }))));
    publish_acme(&net, vec![]);
    let listed = list(&core);
    let astro = listing(&listed, ASTRO);
    assert_eq!(astro["signer"], "release", "{astro}");
    assert_eq!(astro["groups"], json!(["dev-tools"]), "{astro}");
    assert_eq!(astro["verified"], true);
}

#[test]
fn a_signed_market_entry_says_its_key_signed_it() {
    let (home, net, key) = (home("signer-market"), Net::default(), MarketKey::new());
    let core = signed_desk(&home, &net, &key);
    let (_, entry) = tracker(&net);
    publish_signed(&net, &key, json!([entry]));
    let listed = list(&core);
    assert_eq!(listed["problems"], json!([]), "{listed}");
    let found = listing(&listed, TRACKER);
    assert_eq!(found["signer"], "market", "{found}");
    assert_eq!(found.get("groups"), None, "{found}");
    assert_eq!(found["verified"], true);
}

#[test]
fn the_endue_index_and_an_unsigned_index_name_no_signer() {
    let (home, net) = (home("signer-none"), Net::default());
    let indexes = json!([ENDUE_INDEX, ACME]);
    let core = desk(&home, &net, None, &MarketKey::new(), indexes);
    let bytes = bundle(view_manifest("market.week-test", "1.0.0", json!([])), &[]);
    let url = "https://market.endue.test/market/week.desk-app";
    let entry = market_entry("market.week-test", "view", url, &bytes, json!([]));
    let index = json!({ "format": "desk-market-index/1", "entries": [entry] });
    net.put(ENDUE_INDEX, serde_json::to_vec(&index).unwrap());
    publish_acme(&net, vec![]);
    let listed = list(&core);
    assert_eq!(listed["problems"], json!([]), "{listed}");
    let (endue, acme) = (
        listing(&listed, "market.week-test"),
        listing(&listed, "acme.board"),
    );
    assert_eq!(endue["verified"], true, "{endue}");
    assert_eq!(acme["verified"], false, "{acme}");
    for found in [endue, acme] {
        assert_eq!(found.get("signer"), None, "{found}");
        assert_eq!(found.get("groups"), None, "{found}");
    }
}

#[test]
fn no_index_puts_its_entry_in_a_group() {
    let (home, net, key) = (home("signer-groups"), Net::default(), MarketKey::new());
    let core = signed_desk(&home, &net, &key);
    let (_, mut entry) = tracker(&net);
    entry["tags"] = json!(["dev-tools"]);
    publish_signed(&net, &key, json!([entry.clone()]));
    let listed = list(&core);
    let found = listing(&listed, TRACKER);
    assert_eq!(found["signer"], "market", "{found}");
    assert_eq!(
        found["entry"]["tags"],
        json!(["dev-tools"]),
        "the publisher's words stay"
    );
    assert_eq!(
        found.get("groups"),
        None,
        "tags never make a group: {found}"
    );
    // An index that names groups for its entry puts it in none: no listing carries groups.
    entry["groups"] = json!(["dev-tools"]);
    publish_signed(&net, &key, json!([entry]));
    let listed = list(&core);
    let entries = listed["entries"].as_array().unwrap();
    for found in entries {
        assert_eq!(found.get("groups"), None, "{found}");
    }
}

#[test]
fn an_official_install_pinned_to_another_bundle_refuses_and_downloads_nothing() {
    let (home, net, key) = (home("pin-official"), Net::default(), UpdaterKey::new());
    let core = official_desk(&home, &net, &key);
    let url = publish_astro(&net, &key, "1.2.0");
    publish_acme(&net, vec![]);
    list(&core);
    let reviewed = sha256_hex(&app_bundle(ASTRO, "1.1.0", asks(), 0));
    net.forget_requests();
    let answer = install_pinned(&core, ASTRO, asks(), &reviewed);
    refused(
        answer,
        ErrorCode::InvalidParams,
        &[ASTRO, "changed since it was reviewed"],
        "official",
    );
    assert_eq!(
        net.downloads(),
        Vec::<String>::new(),
        "no bundle is downloaded"
    );
    assert!(!net.requests().contains(&url), "{:?}", net.requests());
    assert!(!net.fetched().contains(&url), "{:?}", net.fetched());
    nothing_of(&core, &home, ASTRO);
}

#[test]
fn a_market_install_pinned_to_another_bundle_refuses_and_downloads_nothing() {
    let (home, net, key) = (home("pin-market"), Net::default(), MarketKey::new());
    let core = signed_desk(&home, &net, &key);
    let (_, entry) = tracker(&net);
    publish_signed(&net, &key, json!([entry]));
    list(&core);
    let reviewed = sha256_hex(&app_bundle(TRACKER, "0.9.0", json!([]), 0));
    net.forget_requests();
    let answer = install_pinned(&core, TRACKER, json!([]), &reviewed);
    refused(
        answer,
        ErrorCode::InvalidParams,
        &[TRACKER, "changed since it was reviewed"],
        "market",
    );
    let fetched = net.fetched();
    assert!(!fetched.iter().any(|u| u == TRACKER_URL), "{fetched:?}");
    assert_eq!(net.downloads(), Vec::<String>::new());
    nothing_of(&core, &home, TRACKER);
}

#[test]
fn an_install_pinned_to_the_listed_bundle_installs() {
    let (home, net, updater) = (home("pin-listed"), Net::default(), UpdaterKey::new());
    let market_key = MarketKey::new();
    let core = desk(
        &home,
        &net,
        Some(&updater),
        &market_key,
        json!([SIGNED_INDEX]),
    );
    publish_astro(&net, &updater, "1.2.0");
    let (bytes, entry) = tracker(&net);
    publish_signed(&net, &market_key, json!([entry]));
    let listed = list(&core);
    let astro_sha = listing(&listed, ASTRO)["entry"]["sha256"].clone();
    let astro_sha = astro_sha.as_str().unwrap();
    assert_eq!(
        astro_sha,
        sha256_hex(&app_bundle(ASTRO, "1.2.0", asks(), 0))
    );
    install_pinned(&core, ASTRO, asks(), astro_sha).expect("the official app installs");
    assert_eq!(installed(&core, ASTRO).as_deref(), Some("1.2.0"));
    assert_eq!(record(&home, ASTRO).unwrap()["sha256"], astro_sha);
    let tracker_sha = sha256_hex(&bytes);
    install_pinned(&core, TRACKER, json!([]), &tracker_sha).expect("the market app installs");
    assert_eq!(installed(&core, TRACKER).as_deref(), Some("1.0.0"));
    assert_eq!(record(&home, TRACKER).unwrap()["sha256"], tracker_sha);
}

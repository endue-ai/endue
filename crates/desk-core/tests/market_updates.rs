//! Market apps that update by themselves (#1953, ADR 0914): market.list says which update may
//! install without asking (a signed market's key checked it, it comes from the market and publisher
//! of the installed version, its version is higher, it asks nothing new, the installed version was
//! not withdrawn, and the app's updates are automatic), and app.set_updates keeps each app's choice:
//! automatic, ask or pinned, across updates and going back. The network is a map the test gives.

#[path = "common/signed_market.rs"]
mod signed_market;
mod support;

use std::fs;
use std::path::{Path, PathBuf};

use desk_bridge::ErrorCode;
use desk_core::Core;
use serde_json::{Value, json};
use signed_market::*;
use support::{app_manage, call, home, named};

const CLOCK: &str = "market.clock";

fn none() -> Value {
    json!([])
}

fn fetch() -> Value {
    json!([{ "permission": "net:fetch", "hosts": ["api.clock.test"] }])
}

fn set_updates(core: &Core, id: &str, updates: &str) -> Result<Value, desk_bridge::BridgeError> {
    let params = json!({ "app": id, "updates": updates, "scope": app_manage() });
    call(core, RUNTIME, "app.set_updates", params)
}

fn go_back(core: &Core, id: &str) -> Result<Value, desk_bridge::BridgeError> {
    let params = json!({ "app": id, "scope": app_manage() });
    call(core, RUNTIME, "app.go_back", params)
}

fn record_path(home: &Path, id: &str) -> PathBuf {
    market_dir(home).join(".market").join(format!("{id}.json"))
}

fn record(home: &Path, id: &str) -> Value {
    serde_json::from_slice(&fs::read(record_path(home, id)).unwrap()).unwrap()
}

/// A desk with `market.clock` 1.0.0 installed, asking `permissions`.
fn installed(tag: &str, permissions: Value) -> (PathBuf, Web, Key, Core) {
    let (home, web, key) = (home(tag), Web::default(), Key::new());
    let core = desk(&home, &web, &key);
    publish(&web, &key, &[Listed(CLOCK, "1.0.0", permissions)], 100);
    install(&core, CLOCK).unwrap();
    (home, web, key, core)
}

#[test]
fn an_update_that_changes_nothing_for_the_person_lists_as_automatic() {
    let (_home, web, key, core) = installed("auto-ok", none());
    let listed = listing(&core, CLOCK);
    assert_eq!(listed["updates"], "automatic", "{listed}");
    assert!(listed.get("automatic").is_none(), "{listed}");
    publish(&web, &key, &[Listed(CLOCK, "1.1.0", none())], 200);
    let listed = listing(&core, CLOCK);
    assert_eq!(listed["state"], "update");
    assert_eq!(listed["automatic"], true, "{listed}");
    assert_eq!(listed["updates"], "automatic");
}

#[test]
fn a_new_permission_asks() {
    let (_home, web, key, core) = installed("auto-permission", none());
    publish(&web, &key, &[Listed(CLOCK, "1.1.0", fetch())], 200);
    let listed = listing(&core, CLOCK);
    assert_eq!(listed["state"], "update");
    assert!(listed.get("automatic").is_none(), "{listed}");
}

#[test]
fn another_publisher_asks() {
    let (_home, web, key, core) = installed("auto-publisher", none());
    publish_by(
        &web,
        &key,
        &[Listed(CLOCK, "1.1.0", none())],
        200,
        "Someone else",
    );
    let listed = listing(&core, CLOCK);
    assert_eq!(listed["state"], "update");
    assert!(listed.get("automatic").is_none(), "{listed}");
}

#[test]
fn the_same_version_published_again_asks() {
    // Installed asking net:fetch; the market now serves other bytes as 1.0.0, asking nothing.
    let (_home, web, key, core) = installed("auto-same", fetch());
    publish(&web, &key, &[Listed(CLOCK, "1.0.0", none())], 200);
    let listed = listing(&core, CLOCK);
    assert_eq!(listed["state"], "update", "{listed}");
    assert!(listed.get("automatic").is_none(), "{listed}");
}

#[test]
fn a_withdrawn_installed_version_asks() {
    let (_home, web, key, core) = installed("auto-withdrawn", none());
    let old = sha256_of(CLOCK, "1.0.0");
    publish(&web, &key, &[Listed(CLOCK, "1.1.0", none())], 200);
    withdraw(&web, &key, &[(CLOCK, "1.0.0", &old, "broken")], 200);
    let listed = listing(&core, CLOCK);
    assert_eq!(listed["state"], "update");
    assert!(listed.get("automatic").is_none(), "{listed}");
}

#[test]
fn an_install_records_the_publisher_and_a_record_from_before_asks() {
    let (home, web, key, core) = installed("auto-record", none());
    assert_eq!(record(&home, CLOCK)["publisher"], "Test");
    let mut old = record(&home, CLOCK);
    old.as_object_mut().unwrap().remove("publisher");
    fs::write(record_path(&home, CLOCK), serde_json::to_vec(&old).unwrap()).unwrap();
    publish(&web, &key, &[Listed(CLOCK, "1.1.0", none())], 200);
    let listed = listing(&core, CLOCK);
    assert!(listed.get("automatic").is_none(), "{listed}");
    // Installing that update by hand records it again.
    install(&core, CLOCK).unwrap();
    assert_eq!(record(&home, CLOCK)["publisher"], "Test");
}

#[test]
fn ask_and_pinned_are_kept_and_never_automatic() {
    for choice in ["ask", "pinned"] {
        let (_home, web, key, core) = installed(&format!("auto-{choice}"), none());
        let answer = set_updates(&core, CLOCK, choice).unwrap();
        assert_eq!(answer, json!({ "app": CLOCK, "updates": choice }));
        publish(&web, &key, &[Listed(CLOCK, "1.1.0", none())], 200);
        let listed = listing(&core, CLOCK);
        assert_eq!(listed["updates"], choice);
        assert_eq!(
            listed["state"], "update",
            "a pinned app can still be updated by hand"
        );
        assert!(listed.get("automatic").is_none(), "{listed}");
    }
}

#[test]
fn the_choice_survives_an_update_and_going_back() {
    let (home, web, key, core) = installed("auto-survives", none());
    set_updates(&core, CLOCK, "pinned").unwrap();
    publish(&web, &key, &[Listed(CLOCK, "1.1.0", none())], 200);
    install(&core, CLOCK).unwrap();
    assert_eq!(listing(&core, CLOCK)["updates"], "pinned");
    set_updates(&core, CLOCK, "ask").unwrap();
    go_back(&core, CLOCK).unwrap();
    assert_eq!(record(&home, CLOCK)["version"], "1.0.0");
    assert_eq!(listing(&core, CLOCK)["updates"], "ask");
    set_updates(&core, CLOCK, "automatic").unwrap();
    assert!(
        record(&home, CLOCK).get("updates").is_none(),
        "automatic is the default"
    );
}

#[test]
fn set_updates_refuses_what_no_market_installed_an_official_app_and_a_caller_without_manage() {
    let (home, web, key, core) = installed("auto-refuses", none());
    let missing = set_updates(&core, "market.notes", "ask").unwrap_err();
    assert_eq!(missing.code, ErrorCode::NotFound, "{}", missing.message);

    let params = json!({ "app": CLOCK, "updates": "ask", "scope": app_manage() });
    let refused = call(&core, "market.other", "app.set_updates", params).unwrap_err();
    assert_eq!(
        refused.code,
        ErrorCode::PermissionDenied,
        "{}",
        refused.message
    );

    let mut written = record(&home, CLOCK);
    written["official"] = json!("0.9.0");
    fs::write(
        record_path(&home, CLOCK),
        serde_json::to_vec(&written).unwrap(),
    )
    .unwrap();
    let official = set_updates(&core, CLOCK, "ask").unwrap_err();
    assert_eq!(
        official.code,
        ErrorCode::PermissionDenied,
        "{}",
        official.message
    );
    publish(&web, &key, &[Listed(CLOCK, "1.1.0", none())], 200);
    let listed = listing(&core, CLOCK);
    assert!(listed.get("updates").is_none(), "{listed}");
    assert!(listed.get("automatic").is_none(), "{listed}");
}

#[test]
fn a_listing_of_an_app_not_installed_says_no_updates() {
    let (home, web, key) = (home("auto-available"), Web::default(), Key::new());
    let core = desk(&home, &web, &key);
    publish(&web, &key, &[Listed(CLOCK, "1.0.0", none())], 100);
    let listed = listing(&core, CLOCK);
    assert_eq!(listed["state"], "available");
    assert!(listed.get("updates").is_none(), "{listed}");
    assert!(listed.get("automatic").is_none(), "{listed}");
}

#[test]
fn an_update_and_going_back_are_told_as_updated_and_a_first_install_as_installed() {
    // So a window that sleeps or was closed is not opened by an update (ADR 0914).
    let (home, web, key) = (home("auto-told"), Web::default(), Key::new());
    let core = desk(&home, &web, &key);
    let deliveries = core.events().subscribe_addressed();
    let changes = |deliveries| {
        named(deliveries, "app.changed")
            .iter()
            .filter(|seen| seen.data()["app"] == CLOCK)
            .map(|seen| {
                seen.data()["change"]
                    .as_str()
                    .unwrap_or_default()
                    .to_owned()
            })
            .collect::<Vec<_>>()
    };
    publish(&web, &key, &[Listed(CLOCK, "1.0.0", none())], 100);
    install(&core, CLOCK).unwrap();
    assert_eq!(changes(&deliveries), ["installed"]);
    publish(&web, &key, &[Listed(CLOCK, "1.1.0", none())], 200);
    install(&core, CLOCK).unwrap();
    assert_eq!(changes(&deliveries), ["updated"]);
    go_back(&core, CLOCK).unwrap();
    assert_eq!(changes(&deliveries), ["updated"]);
}

/// The sha256 of the bundle the market serves for `id` at `version`, asking nothing.
fn sha256_of(id: &str, version: &str) -> String {
    desk_update::verify::sha256_hex(&bundle(id, version, &none()))
}

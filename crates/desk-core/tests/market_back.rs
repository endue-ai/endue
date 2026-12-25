//! Going back after a bad update of a market app (#1949, ADR 0912): an update keeps the version it
//! replaced, one per app; app.go_back puts it back as it landed, with the permissions it was given,
//! and the version gone back from is not offered again until its market lists another. Nothing is
//! kept for an official app, a withdrawn version or a changed folder; a kept version goes with its
//! app, and when its market withdraws it. The network is a map the test gives, never the real one.

#[path = "common/signed_market.rs"]
mod signed_market;
mod support;

use std::fs;
use std::path::Path;

use desk_bridge::ErrorCode;
use desk_core::Core;
use desk_update::verify::sha256_hex;
use serde_json::{Value, json};
use signed_market::*;
use support::{app_manage, call, home};

const CLOCK: &str = "market.clock";

fn none() -> Value {
    json!([])
}

/// The sha256 of the bundle the market serves for `id` at `version`, asking nothing.
fn sha(id: &str, version: &str) -> String {
    sha256_hex(&bundle(id, version, &none()))
}

fn go_back(core: &Core, id: &str) -> Result<Value, desk_bridge::BridgeError> {
    let params = json!({ "app": id, "scope": app_manage() });
    call(core, RUNTIME, "app.go_back", params)
}

/// The page of `id` as it is on disk now.
fn page(home: &Path, id: &str) -> String {
    fs::read_to_string(market_dir(home).join(id).join("ui/index.html")).unwrap()
}

/// What `.previous` holds, by name, hidden staging copies included.
fn kept(home: &Path) -> Vec<String> {
    let dir = market_dir(home).join(".previous");
    let mut names: Vec<String> = fs::read_dir(dir)
        .into_iter()
        .flatten()
        .flatten()
        .map(|e| e.file_name().to_string_lossy().into_owned())
        .collect();
    names.sort();
    names
}

/// A desk with `market.clock` 1.0.0 installed and then updated to 1.1.0.
fn updated(tag: &str) -> (std::path::PathBuf, Web, Key, Core) {
    let (home, web, key) = (home(tag), Web::default(), Key::new());
    let core = desk(&home, &web, &key);
    publish(&web, &key, &[Listed(CLOCK, "1.0.0", none())], 100);
    install(&core, CLOCK).unwrap();
    publish(&web, &key, &[Listed(CLOCK, "1.1.0", none())], 200);
    assert_eq!(listing(&core, CLOCK)["state"], "update");
    install(&core, CLOCK).unwrap();
    (home, web, key, core)
}

#[test]
fn an_update_keeps_the_version_it_replaced_and_going_back_puts_it_in_place() {
    let (home, web, key, core) = updated("back-ok");
    assert_eq!(version(&core, CLOCK).as_deref(), Some("1.1.0"));
    let listed = listing(&core, CLOCK);
    assert_eq!(listed["state"], "installed");
    assert_eq!(listed["previous"], "1.0.0", "{listed}");

    let back = go_back(&core, CLOCK).unwrap();
    assert_eq!(back["from"], "1.1.0");
    assert_eq!(back["to"], "1.0.0");
    assert_eq!(back["app"]["manifest"]["version"], "1.0.0");
    assert_eq!(version(&core, CLOCK).as_deref(), Some("1.0.0"));
    assert_eq!(page(&home, CLOCK), "<p>market.clock 1.0.0</p>");
    assert!(app(&core, CLOCK).unwrap().enabled);

    // 1.1.0 is not offered again, and nothing is kept to go back to now.
    let listed = listing(&core, CLOCK);
    assert_eq!(listed["state"], "installed", "{listed}");
    assert_eq!(listed["installed"], "1.0.0");
    assert!(listed.get("previous").is_none(), "{listed}");
    assert_eq!(go_back(&core, CLOCK).unwrap_err().code, ErrorCode::NotFound);

    // A newer version is an update again, and installing it keeps 1.0.0.
    publish(&web, &key, &[Listed(CLOCK, "1.2.0", none())], 300);
    assert_eq!(listing(&core, CLOCK)["state"], "update");
    install(&core, CLOCK).unwrap();
    assert_eq!(listing(&core, CLOCK)["previous"], "1.0.0");
}

#[test]
fn one_version_is_kept_per_app() {
    let (home, web, key, core) = updated("back-one");
    publish(&web, &key, &[Listed(CLOCK, "1.2.0", none())], 300);
    install(&core, CLOCK).unwrap();
    assert_eq!(listing(&core, CLOCK)["previous"], "1.1.0");
    assert_eq!(kept(&home), [CLOCK.to_owned(), format!("{CLOCK}.json")]);
    // The same version again keeps nothing new.
    let params = json!({ "id": CLOCK, "accept": [], "scope": app_manage() });
    call(&core, RUNTIME, "app.install", params).unwrap();
    assert_eq!(listing(&core, CLOCK)["previous"], "1.1.0");
}

#[test]
fn going_back_gives_the_kept_version_its_own_permissions() {
    let (home, web, key) = (home("back-grants"), Web::default(), Key::new());
    let core = desk(&home, &web, &key);
    publish(&web, &key, &[Listed(CLOCK, "1.0.0", none())], 100);
    install(&core, CLOCK).unwrap();
    let fetch = json!([{ "permission": "net:fetch", "hosts": ["api.clock.test"] }]);
    publish(&web, &key, &[Listed(CLOCK, "1.1.0", fetch)], 200);
    install(&core, CLOCK).unwrap();
    let fetches = |core: &Core| granted(core, CLOCK).contains(&"net:fetch".to_owned());
    assert!(fetches(&core), "{:?}", granted(&core, CLOCK));

    go_back(&core, CLOCK).unwrap();
    assert!(!fetches(&core), "{:?}", granted(&core, CLOCK));
}

#[test]
fn removing_the_app_takes_its_kept_version() {
    let (home, _web, _key, core) = updated("back-remove");
    assert!(!kept(&home).is_empty());
    let params = json!({ "app": CLOCK, "scope": app_manage() });
    call(&core, RUNTIME, "app.remove", params).unwrap();
    assert!(kept(&home).is_empty(), "{:?}", kept(&home));
    assert_eq!(go_back(&core, CLOCK).unwrap_err().code, ErrorCode::NotFound);
}

#[test]
fn with_nothing_kept_going_back_is_not_found() {
    let (home, web, key) = (home("back-none"), Web::default(), Key::new());
    let core = desk(&home, &web, &key);
    assert_eq!(go_back(&core, CLOCK).unwrap_err().code, ErrorCode::NotFound);
    publish(&web, &key, &[Listed(CLOCK, "1.0.0", none())], 100);
    install(&core, CLOCK).unwrap();
    assert!(listing(&core, CLOCK).get("previous").is_none());
    assert_eq!(go_back(&core, CLOCK).unwrap_err().code, ErrorCode::NotFound);
}

#[test]
fn a_withdrawn_version_is_never_kept() {
    let (home, web, key) = (home("back-withdrawn-kept"), Web::default(), Key::new());
    let core = desk(&home, &web, &key);
    publish(&web, &key, &[Listed(CLOCK, "1.0.0", none())], 100);
    install(&core, CLOCK).unwrap();
    // Its market withdraws 1.0.0 and lists 1.1.0: the update keeps nothing.
    publish(&web, &key, &[Listed(CLOCK, "1.1.0", none())], 200);
    withdraw(
        &web,
        &key,
        &[(CLOCK, "1.0.0", &sha(CLOCK, "1.0.0"), "broken")],
        200,
    );
    assert_eq!(listing(&core, CLOCK)["state"], "update");
    install(&core, CLOCK).unwrap();
    assert!(listing(&core, CLOCK).get("previous").is_none());
    assert!(kept(&home).is_empty(), "{:?}", kept(&home));
}

#[test]
fn a_kept_version_its_market_withdraws_is_dropped_and_never_gone_back_to() {
    // Withdrawn after it was kept: the next read of the list drops it.
    let (home, web, key, core) = updated("back-withdrawn-later");
    withdraw(
        &web,
        &key,
        &[(CLOCK, "1.0.0", &sha(CLOCK, "1.0.0"), "leaks")],
        300,
    );
    assert!(listing(&core, CLOCK).get("previous").is_none());
    assert!(kept(&home).is_empty(), "{:?}", kept(&home));
    assert_eq!(go_back(&core, CLOCK).unwrap_err().code, ErrorCode::NotFound);

    // Withdrawn with no read of the list since: going back reads it and refuses.
    let (home, web, key, core) = updated("back-withdrawn-now");
    withdraw(
        &web,
        &key,
        &[(CLOCK, "1.0.0", &sha(CLOCK, "1.0.0"), "leaks")],
        300,
    );
    let refused = go_back(&core, CLOCK).unwrap_err();
    assert_eq!(
        refused.code,
        ErrorCode::PermissionDenied,
        "{}",
        refused.message
    );
    assert!(refused.message.contains("withdrawn"), "{}", refused.message);
    assert_eq!(version(&core, CLOCK).as_deref(), Some("1.1.0"));
    assert!(kept(&home).is_empty(), "{:?}", kept(&home));
}

#[test]
fn a_folder_changed_since_it_landed_is_not_kept() {
    let (home, web, key) = (home("back-changed"), Web::default(), Key::new());
    let core = desk(&home, &web, &key);
    publish(&web, &key, &[Listed(CLOCK, "1.0.0", none())], 100);
    install(&core, CLOCK).unwrap();
    let file = market_dir(&home).join(CLOCK).join("ui/index.html");
    fs::write(&file, "<p>edited by hand</p>").unwrap();
    publish(&web, &key, &[Listed(CLOCK, "1.1.0", none())], 200);
    install(&core, CLOCK).unwrap();
    assert!(listing(&core, CLOCK).get("previous").is_none());
    assert!(kept(&home).is_empty(), "{:?}", kept(&home));
}

#[test]
fn a_kept_folder_changed_since_it_was_kept_is_not_put_back() {
    let (home, _web, _key, core) = updated("back-kept-changed");
    let file = market_dir(&home)
        .join(".previous")
        .join(CLOCK)
        .join("ui/index.html");
    fs::write(&file, "<p>edited by hand</p>").unwrap();
    let refused = go_back(&core, CLOCK).unwrap_err();
    assert_eq!(
        refused.code,
        ErrorCode::InvalidParams,
        "{}",
        refused.message
    );
    assert_eq!(version(&core, CLOCK).as_deref(), Some("1.1.0"));
    assert_eq!(page(&home, CLOCK), "<p>market.clock 1.1.0</p>");
    assert!(kept(&home).is_empty(), "{:?}", kept(&home));
}

#[test]
fn an_official_app_keeps_nothing_and_does_not_go_back() {
    let (home, web, key) = (home("back-official"), Web::default(), Key::new());
    let core = desk(&home, &web, &key);
    publish(&web, &key, &[Listed(CLOCK, "1.0.0", none())], 100);
    install(&core, CLOCK).unwrap();
    // Its record says the desk's release list installed it (ADR 0861).
    let record = market_dir(&home)
        .join(".market")
        .join(format!("{CLOCK}.json"));
    let mut written: Value = serde_json::from_slice(&fs::read(&record).unwrap()).unwrap();
    written["official"] = json!("0.9.0");
    fs::write(&record, serde_json::to_vec(&written).unwrap()).unwrap();
    publish(&web, &key, &[Listed(CLOCK, "1.1.0", none())], 200);
    install(&core, CLOCK).unwrap();
    assert!(kept(&home).is_empty(), "{:?}", kept(&home));

    // And with a version kept before it became official, going back is refused.
    let (home, _web, _key, core) = updated("back-official-kept");
    let record = market_dir(&home)
        .join(".market")
        .join(format!("{CLOCK}.json"));
    let mut written: Value = serde_json::from_slice(&fs::read(&record).unwrap()).unwrap();
    written["official"] = json!("0.9.0");
    fs::write(&record, serde_json::to_vec(&written).unwrap()).unwrap();
    let refused = go_back(&core, CLOCK).unwrap_err();
    assert_eq!(
        refused.code,
        ErrorCode::PermissionDenied,
        "{}",
        refused.message
    );
    assert_eq!(version(&core, CLOCK).as_deref(), Some("1.1.0"));
}

#[test]
fn going_back_needs_app_manage() {
    let (_home, _web, _key, core) = updated("back-scope");
    let params = json!({ "app": CLOCK, "scope": app_manage() });
    let refused = call(&core, "market.clock", "app.go_back", params).unwrap_err();
    assert_eq!(refused.code, ErrorCode::PermissionDenied);
    assert_eq!(version(&core, CLOCK).as_deref(), Some("1.1.0"));
}

#[test]
fn a_desk_that_never_updated_has_no_kept_versions_folder() {
    let (home, web, key) = (home("back-no-folder"), Web::default(), Key::new());
    let core = desk(&home, &web, &key);
    publish(&web, &key, &[Listed(CLOCK, "1.0.0", none())], 100);
    install(&core, CLOCK).unwrap();
    list(&core);
    let _ = go_back(&core, CLOCK);
    assert!(!market_dir(&home).join(".previous").exists());
}

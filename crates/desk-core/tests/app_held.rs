//! A removal that can be undone (#1961, ADR 0929): `app.remove` with `keep` takes a market or
//! official app out of the desk at once (app.list, its grants) while its folder, record and data
//! wait untouched for seven days; `app.restore` puts it back as it was within them. When the seven
//! days end, or another install of its id comes first, the kept copy and its data go for good.
//! Keys are made for the run; the network is a map the test gives, the clock is the test's.

#[path = "common/official.rs"]
mod official;
#[path = "common/official_desk.rs"]
mod official_desk;
mod support;

use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::{Duration, UNIX_EPOCH};

use desk_bridge::{BridgeError, ErrorCode};
use desk_core::Core;
use official::*;
use official_desk::*;
use serde_json::{Value, json};
use support::{Hand, app_manage, call, home, set_enabled};

const CLOCK: &str = "market.clock";
const DOCKER: &str = "endue.docker";
const START: u64 = 1_798_761_600;
const WEEK: u64 = 7 * 24 * 60 * 60;

struct Desk {
    home: PathBuf,
    net: Net,
    updater: UpdaterKey,
    market: MarketKey,
    hand: Arc<Hand>,
    core: Core,
}

fn core_of(
    home: &Path,
    net: &Net,
    updater: &UpdaterKey,
    market: &MarketKey,
    hand: &Arc<Hand>,
) -> Core {
    let core = bare(home, net, Some((updater, VERSION)), market).with_clock(hand.clone());
    ready(core, json!([SIGNED_INDEX]))
}

/// A desk with market Clock (asking `asks()`) and official Docker installed.
fn held_desk(tag: &str) -> Desk {
    let (home, net) = (home(tag), Net::default());
    let (updater, market) = (UpdaterKey::new(), MarketKey::new());
    let hand = Arc::new(Hand::new(UNIX_EPOCH + Duration::from_secs(START)));
    let core = core_of(&home, &net, &updater, &market, &hand);
    let docker = app_bundle(DOCKER, "1.0.0", json!([]), 0);
    let docker = listed(&net, DOCKER, "1.0.0", "app", json!([]), docker);
    publish(
        &net,
        &updater,
        release(VERSION, Some(json!({ DOCKER: docker }))),
    );
    let bytes = app_bundle(CLOCK, "1.0.0", asks(), 0);
    let url = format!("{SIGNED}{CLOCK}-1.0.0.desk-app");
    let entry = market_entry(CLOCK, "app", &url, &bytes, asks());
    net.put(&url, bytes);
    publish_signed(&net, &market, json!([entry]));
    install(&core, CLOCK, asks(), Some(SIGNED_INDEX)).unwrap();
    install(&core, DOCKER, json!([]), None).unwrap();
    Desk {
        home,
        net,
        updater,
        market,
        hand,
        core,
    }
}

fn keep(core: &Core, id: &str) -> Result<Value, BridgeError> {
    let params = json!({ "app": id, "keep": true, "scope": app_manage() });
    call(core, RUNTIME, "app.remove", params)
}

fn restore(core: &Core, id: &str) -> Result<Value, BridgeError> {
    call(
        core,
        RUNTIME,
        "app.restore",
        json!({ "app": id, "scope": app_manage() }),
    )
}

fn installed(core: &Core) -> Vec<String> {
    let apps = call(core, RUNTIME, "app.list", json!({ "scope": app_manage() })).unwrap();
    let apps = apps["apps"].as_array().cloned().unwrap_or_default();
    apps.iter()
        .map(|a| a["id"].as_str().unwrap_or_default().to_owned())
        .collect()
}

fn grants(core: &Core, id: &str) -> usize {
    let params = json!({ "scope": { "permission": "perm:manage" } });
    let all = call(core, RUNTIME, "perm.list", params).unwrap();
    let all = all["grants"].as_array().cloned().unwrap_or_default();
    all.iter().filter(|g| g["caller"] == id).count()
}

fn put(core: &Core, id: &str, key: &str, value: Value) {
    call(core, id, "store.set", json!({ "key": key, "value": value })).unwrap();
}

fn got(core: &Core, id: &str, key: &str) -> Value {
    call(core, id, "store.get", json!({ "key": key })).unwrap()["value"].clone()
}

fn state(core: &Core, id: &str) -> Value {
    let listed = list(core);
    let entries = listed["entries"].as_array().cloned().unwrap_or_default();
    let found = entries.into_iter().find(|e| e["entry"]["id"] == id);
    found.map_or(Value::Null, |e| e["state"].clone())
}

#[test]
fn a_kept_removal_takes_the_app_out_and_says_what_went() {
    let desk = held_desk("held-out");
    put(&desk.core, CLOCK, "notes", json!(["a"]));
    put(&desk.core, CLOCK, "zone", json!("Asia/Seoul"));
    let before = grants(&desk.core, CLOCK);
    assert!(before >= 1, "its declared permission is granted");
    let answer = keep(&desk.core, CLOCK).unwrap();
    let kept = &answer["kept"];
    assert_eq!(kept["keys"], 2, "{answer}");
    assert_eq!(kept["grants"], json!(before), "{answer}");
    assert_eq!(
        kept["until"], "2027-01-08T00:00:00Z",
        "seven days on: {answer}"
    );
    assert!(!installed(&desk.core).contains(&CLOCK.to_owned()));
    assert_eq!(grants(&desk.core, CLOCK), 0);
    assert_eq!(state(&desk.core, CLOCK), "available");
    assert!(
        !market_dir(&desk.home).join(CLOCK).exists(),
        "its folder left the apps"
    );
}

#[test]
fn restore_puts_it_back_as_it_was() {
    let desk = held_desk("held-back");
    put(&desk.core, CLOCK, "zone", json!("Asia/Seoul"));
    let before = grants(&desk.core, CLOCK);
    keep(&desk.core, CLOCK).unwrap();
    desk.hand.set(WEEK - 60);
    let answer = restore(&desk.core, CLOCK).unwrap();
    assert_eq!(answer["app"]["id"], CLOCK, "{answer}");
    assert_eq!(answer["app"]["enabled"], true, "{answer}");
    assert!(installed(&desk.core).contains(&CLOCK.to_owned()));
    assert_eq!(got(&desk.core, CLOCK, "zone"), "Asia/Seoul");
    assert_eq!(grants(&desk.core, CLOCK), before);
    assert_eq!(state(&desk.core, CLOCK), "installed");
    let err = restore(&desk.core, CLOCK).unwrap_err();
    assert_eq!(
        err.code,
        ErrorCode::NotFound,
        "put back once: {}",
        err.message
    );
    // One turned off comes back off.
    set_enabled(&desk.core, CLOCK, false);
    keep(&desk.core, CLOCK).unwrap();
    assert_eq!(restore(&desk.core, CLOCK).unwrap()["app"]["enabled"], false);
}

/// app.list's `missing`.
fn missing(core: &Core) -> Value {
    let listed = call(core, RUNTIME, "app.list", json!({ "scope": app_manage() })).unwrap();
    listed.get("missing").cloned().unwrap_or(Value::Null)
}

#[test]
fn a_kept_removal_is_missing_until_it_is_put_back_or_its_days_end() {
    let desk = held_desk("held-missing");
    assert_eq!(missing(&desk.core), Value::Null);
    keep(&desk.core, CLOCK).unwrap();
    // Its windows, files and places wait as long as it can be put back (ADR 0963).
    let held = json!([{
        "id": CLOCK,
        "since": "2027-01-01T00:00:00Z",
        "removed": "2027-01-08T00:00:00Z"
    }]);
    assert_eq!(missing(&desk.core), held);
    desk.hand.set(WEEK - 60);
    assert_eq!(missing(&desk.core), held, "a minute before its days end");
    restore(&desk.core, CLOCK).unwrap();
    assert_eq!(missing(&desk.core), Value::Null, "put back");
    keep(&desk.core, CLOCK).unwrap();
    // Kept again a minute before the first week ended: seven days from then.
    desk.hand.set(2 * WEEK - 120);
    assert_eq!(missing(&desk.core)[0]["id"], CLOCK);
    desk.hand.set(2 * WEEK - 60);
    assert_eq!(missing(&desk.core), Value::Null, "its seven days ended");
    // The person's removal for good is not missing.
    remove(&desk.core, DOCKER).unwrap();
    assert_eq!(missing(&desk.core), Value::Null);
}

#[test]
fn after_seven_days_it_goes_for_good() {
    let desk = held_desk("held-gone");
    put(&desk.core, CLOCK, "zone", json!("Asia/Seoul"));
    keep(&desk.core, CLOCK).unwrap();
    desk.hand.set(WEEK + 1);
    list(&desk.core);
    let err = restore(&desk.core, CLOCK).unwrap_err();
    assert_eq!(err.code, ErrorCode::NotFound, "{}", err.message);
    install(&desk.core, CLOCK, asks(), Some(SIGNED_INDEX)).unwrap();
    assert_eq!(
        got(&desk.core, CLOCK, "zone"),
        Value::Null,
        "its data went with it"
    );
}

#[test]
fn another_install_of_its_id_first_takes_the_kept_copy() {
    let desk = held_desk("held-again");
    put(&desk.core, CLOCK, "zone", json!("Asia/Seoul"));
    keep(&desk.core, CLOCK).unwrap();
    install(&desk.core, CLOCK, asks(), Some(SIGNED_INDEX)).unwrap();
    assert_eq!(
        got(&desk.core, CLOCK, "zone"),
        Value::Null,
        "nothing of the old reaches it"
    );
    let err = restore(&desk.core, CLOCK).unwrap_err();
    assert_eq!(err.code, ErrorCode::NotFound, "{}", err.message);
}

#[test]
fn a_restart_keeps_it_out_and_it_can_still_be_put_back() {
    let desk = held_desk("held-restart");
    keep(&desk.core, CLOCK).unwrap();
    drop(desk.core);
    let core = core_of(
        &desk.home,
        &desk.net,
        &desk.updater,
        &desk.market,
        &desk.hand,
    );
    core.install_market_apps();
    assert!(
        !installed(&core).contains(&CLOCK.to_owned()),
        "{:?}",
        installed(&core)
    );
    let answer = restore(&core, CLOCK).unwrap();
    assert_eq!(answer["app"]["id"], CLOCK, "{answer}");
}

#[test]
fn an_official_app_is_kept_and_put_back_too() {
    let desk = held_desk("held-official");
    keep(&desk.core, DOCKER).unwrap();
    assert!(!installed(&desk.core).contains(&DOCKER.to_owned()));
    restore(&desk.core, DOCKER).unwrap();
    assert!(installed(&desk.core).contains(&DOCKER.to_owned()));
}

#[test]
fn what_cannot_be_kept_or_put_back_says_why() {
    let desk = held_desk("held-refused");
    let err = keep(&desk.core, "market.none").unwrap_err();
    assert_eq!(err.code, ErrorCode::NotFound, "{}", err.message);
    // An app no market or release list installed is removed only as before.
    let dir = desk.home.join("local/local.note");
    std::fs::create_dir_all(dir.join("ui")).unwrap();
    std::fs::write(dir.join("ui/index.html"), "<p>note</p>").unwrap();
    let manifest = json!({ "id": "local.note", "version": "0.1.0", "kind": "ui",
        "entry": "ui/index.html" });
    std::fs::write(dir.join("app.json"), manifest.to_string()).unwrap();
    desk.core.install_app(&dir, false);
    let err = keep(&desk.core, "local.note").unwrap_err();
    assert_eq!(err.code, ErrorCode::InvalidParams, "{}", err.message);
    assert!(
        installed(&desk.core).contains(&"local.note".to_owned()),
        "left as it was"
    );
    let err = restore(&desk.core, CLOCK).unwrap_err();
    assert_eq!(
        err.code,
        ErrorCode::NotFound,
        "nothing kept: {}",
        err.message
    );
    // A plain removal still takes everything at once.
    put(&desk.core, CLOCK, "zone", json!("Asia/Seoul"));
    let params = json!({ "app": CLOCK, "scope": app_manage() });
    let answer = call(&desk.core, RUNTIME, "app.remove", params).unwrap();
    assert_eq!(answer.get("kept"), None, "{answer}");
    assert_eq!(
        restore(&desk.core, CLOCK).unwrap_err().code,
        ErrorCode::NotFound
    );
}

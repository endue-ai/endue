//! Installed market apps their market withdrew (#1955, ADR 0915): a read turns the app off, and
//! market.list names it in `withdrawn` with its market's reason and the version kept to go back to,
//! at every read until another version installs or it goes back. The network is a map the test
//! gives.

#[path = "common/signed_market.rs"]
mod signed_market;
mod support;

use desk_core::Core;
use serde_json::{Value, json};
use signed_market::*;
use support::{app_manage, call, home};

const CLOCK: &str = "market.clock";
const TIMER: &str = "market.timer";

fn none() -> Value {
    json!([])
}

fn withdrawn(core: &Core) -> Value {
    list(core).get("withdrawn").cloned().unwrap_or(json!([]))
}

fn go_back(core: &Core, id: &str) -> Result<Value, desk_bridge::BridgeError> {
    let params = json!({ "app": id, "scope": app_manage() });
    call(core, RUNTIME, "app.go_back", params)
}

/// A desk with Clock updated from 1.0.0 to 1.1.0 and Timer at 1.0.0, then 1.1.0 of Clock withdrawn.
fn withdrawn_desk(tag: &str) -> (Web, Key, Core) {
    let (home, web, key) = (home(tag), Web::default(), Key::new());
    let core = desk(&home, &web, &key);
    let listed = [
        Listed(CLOCK, "1.0.0", none()),
        Listed(TIMER, "1.0.0", none()),
    ];
    publish(&web, &key, &listed, 100);
    install(&core, CLOCK).unwrap();
    install(&core, TIMER).unwrap();
    let listed = [
        Listed(CLOCK, "1.1.0", none()),
        Listed(TIMER, "1.0.0", none()),
    ];
    let shas = publish(&web, &key, &listed, 200);
    install(&core, CLOCK).unwrap();
    let sha = shas[&format!("{CLOCK}@1.1.0")].clone();
    withdraw(
        &web,
        &key,
        &[(CLOCK, "1.1.0", &sha, "it deletes your alarms")],
        300,
    );
    (web, key, core)
}

#[test]
fn a_read_turns_a_withdrawn_app_off_and_names_it_with_its_reason_and_kept_version() {
    let (_web, _key, core) = withdrawn_desk("withdrawn-named");
    let named = withdrawn(&core);
    assert_eq!(
        named,
        json!([{
            "app": CLOCK,
            "version": "1.1.0",
            "market": INDEX,
            "reason": "it deletes your alarms",
            "previous": "1.0.0",
        }])
    );
    assert!(
        !app(&core, CLOCK).unwrap().enabled,
        "a withdrawn version is off"
    );
    assert!(
        app(&core, TIMER).unwrap().enabled,
        "the timer was not withdrawn"
    );
    // Named at every read, not only the one that turned it off.
    assert_eq!(withdrawn(&core), named);
}

#[test]
fn going_back_or_another_version_ends_it() {
    let (_web, _key, core) = withdrawn_desk("withdrawn-back");
    assert_eq!(withdrawn(&core).as_array().map(Vec::len), Some(1));
    go_back(&core, CLOCK).unwrap();
    assert_eq!(withdrawn(&core), json!([]));
    assert!(app(&core, CLOCK).unwrap().enabled);

    let (web, key, core) = withdrawn_desk("withdrawn-another");
    let listed = [
        Listed(CLOCK, "1.2.0", none()),
        Listed(TIMER, "1.0.0", none()),
    ];
    publish(&web, &key, &listed, 400);
    install(&core, CLOCK).unwrap();
    assert_eq!(withdrawn(&core), json!([]));
}

#[test]
fn a_withdrawn_app_with_nothing_kept_names_no_version_to_go_back_to() {
    let (home, web, key) = (home("withdrawn-nothing-kept"), Web::default(), Key::new());
    let core = desk(&home, &web, &key);
    let shas = publish(&web, &key, &[Listed(TIMER, "1.0.0", none())], 100);
    install(&core, TIMER).unwrap();
    let sha = shas[&format!("{TIMER}@1.0.0")].clone();
    withdraw(&web, &key, &[(TIMER, "1.0.0", &sha, "")], 200);
    let named = withdrawn(&core);
    assert_eq!(named[0]["app"], TIMER);
    assert_eq!(named[0]["reason"], "no reason given");
    assert!(named[0].get("previous").is_none(), "{named}");
}

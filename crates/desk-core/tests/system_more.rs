//! Acceptance tests of #1099 (ADR 0471) on desk-sys's `FakeSystem`: system.* reads Wi-Fi and
//! Bluetooth when asked, the brightness and do-not-disturb where the system can, sets each in its
//! group, keeps the computer awake for a reason and a run, and opens the settings panes. An agent's
//! radio change through `endue.system` waits for the person once per turn unless the person's line
//! names the radio; the Wi-Fi-off card says Eris stops answering when her brain is remote.

mod common;
mod support;

use std::fs;
use std::path::Path;
use std::sync::Arc;
use std::sync::mpsc::Receiver;
use std::time::Duration;

use common::Echo;
use desk_brain_endue::HttpBrain;
use desk_bridge::ErrorCode;
use desk_core::{Brains, Core, Delivery};
use desk_sys::system::Pane;
use desk_sys::system::fake::{Call, FakeSystem};
use serde_json::{Value, json};
use support::*;

const SYSTEM: &str = "endue.system";
const ERIS: &str = "agent:eris";

fn read() -> Value {
    json!({ "permission": "system:read" })
}

fn control(groups: &[&str]) -> Value {
    json!({ "permission": "system:control", "groups": groups })
}

/// A core with an item index and the built-in System app on, holding every group, on `system`;
/// `brains`, when given, answer turns.
fn core_with(home: &Path, system: &Arc<FakeSystem>, brains: Option<Brains>) -> Core {
    let init = home.join("init.yaml");
    fs::write(&init, "").unwrap();
    let mut core = Core::new(roots(home))
        .with_prompter(NeverAsk)
        .with_init_file(init)
        .with_index_file(home.join("index.sqlite"))
        .with_system(Arc::clone(system) as _);
    if let Some(brains) = brains {
        core = core.with_brains(brains);
    }
    for permission in [
        manage(),
        app_manage(),
        json!({ "permission": "brain:converse" }),
        json!({ "permission": "data:read", "kinds": ["run"] }),
    ] {
        grant(&core, "desk", permission);
    }
    let app = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../apps/system");
    assert!(core.install_app(&app, true).built_in);
    set_enabled(&core, SYSTEM, true);
    grant(&core, SYSTEM, read());
    let all = [
        "sound",
        "appearance",
        "display",
        "session",
        "power",
        "radios",
        "focus",
    ];
    grant(&core, SYSTEM, control(&all));
    for name in ["radios", "wifi", "bluetooth", "keep-awake"] {
        let id = format!("{SYSTEM}.{name}");
        call(
            &core,
            SYSTEM,
            "cmd.register",
            json!({ "id": id, "title": name }),
        )
        .unwrap();
    }
    core
}

fn state(core: &Core, radios: bool) -> Value {
    let params = json!({ "scope": read(), "radios": radios });
    call(core, SYSTEM, "system.state", params).unwrap()
}

fn set(core: &Core, fields: Value, groups: &[&str]) -> Result<Value, desk_bridge::BridgeError> {
    let mut params = fields;
    params["scope"] = control(groups);
    call(core, SYSTEM, "system.set", params)
}

fn act(core: &Core, fields: Value, groups: &[&str]) -> Result<Value, ErrorCode> {
    let mut params = fields;
    params["scope"] = control(groups);
    call(core, SYSTEM, "system.act", params).map_err(|e| e.code)
}

#[test]
fn the_radios_are_read_when_asked_and_what_cannot_be_read_is_absent() {
    let home = home("system-more-read");
    let system = Arc::new(FakeSystem::new());
    let core = core_with(&home, &system, None);
    let plain = state(&core, false);
    assert_eq!(
        (plain["brightness"].clone(), plain["focus"].clone()),
        (json!(70), json!(false))
    );
    assert!(
        plain.get("wifi").is_none()
            && plain.get("bluetooth").is_none()
            && plain.get("awake").is_none()
    );
    let radios = state(&core, true);
    assert_eq!(radios["wifi"], json!({ "on": true, "network": "Home" }));
    assert_eq!(
        radios["bluetooth"],
        json!({ "on": true, "devices": [
            { "name": "AirPods", "connected": true }, { "name": "Keyboard", "connected": false } ] })
    );

    let lacking = Arc::new(
        FakeSystem::new()
            .lacking("brightness")
            .lacking("focus")
            .without_wifi(),
    );
    let other = home.join("lacking");
    fs::create_dir_all(&other).unwrap();
    let core = core_with(&other, &lacking, None);
    let read = state(&core, true);
    assert!(
        read.get("brightness").is_none()
            && read.get("focus").is_none()
            && read.get("wifi").is_none()
    );
}

#[test]
fn each_change_is_in_its_group_and_what_has_no_way_is_unsupported() {
    let home = home("system-more-set");
    let system = Arc::new(FakeSystem::new().lacking("set_bluetooth"));
    let core = core_with(&home, &system, None);

    let outside = set(&core, json!({ "wifi": false }), &["display"]).unwrap_err();
    assert_eq!(outside.code, ErrorCode::PermissionDenied);
    let needed = serde_json::to_value(outside.permission).unwrap();
    assert_eq!(needed["groups"], json!(["display", "radios"]));
    let bright = set(&core, json!({ "brightness": 150 }), &["display"]).unwrap_err();
    assert_eq!(bright.code, ErrorCode::InvalidParams);
    assert!(system.calls().is_empty());

    set(&core, json!({ "wifi": false }), &["radios"]).unwrap();
    let after = set(
        &core,
        json!({ "brightness": 30, "focus": true }),
        &["display", "focus"],
    )
    .unwrap();
    assert_eq!(
        (after["brightness"].clone(), after["focus"].clone()),
        (json!(30), json!(true))
    );
    let none = set(&core, json!({ "bluetooth": false }), &["radios"]).unwrap_err();
    assert_eq!(none.code, ErrorCode::Unsupported);
    assert_eq!(
        system.calls(),
        [Call::Wifi(false), Call::Brightness(30), Call::Focus(true)]
    );
}

#[test]
fn panes_open_in_their_group_and_the_awake_hold_has_a_reason() {
    let home = home("system-more-acts");
    let system = Arc::new(FakeSystem::new());
    let core = core_with(&home, &system, None);

    assert_eq!(
        act(
            &core,
            json!({ "act": "open-settings", "pane": "focus" }),
            &["power"]
        ),
        Err(ErrorCode::PermissionDenied)
    );
    act(
        &core,
        json!({ "act": "open-settings", "pane": "focus" }),
        &["focus"],
    )
    .unwrap();
    assert_eq!(
        act(&core, json!({ "act": "open-settings" }), &["power"]),
        Err(ErrorCode::InvalidParams)
    );
    assert_eq!(
        act(&core, json!({ "act": "keep-awake" }), &["power"]),
        Err(ErrorCode::InvalidParams)
    );
    let stray = json!({ "act": "lock", "reason": "no" });
    assert_eq!(
        act(&core, stray, &["session"]),
        Err(ErrorCode::InvalidParams)
    );
    let gone = json!({ "act": "keep-awake", "reason": "Build", "run": "run-none" });
    assert_eq!(act(&core, gone, &["power"]), Err(ErrorCode::InvalidParams));

    act(
        &core,
        json!({ "act": "keep-awake", "reason": "Copying photos" }),
        &["power"],
    )
    .unwrap();
    assert_eq!(state(&core, false)["awake"]["reason"], "Copying photos");
    act(
        &core,
        json!({ "act": "keep-awake", "reason": "Build", "minutes": 30 }),
        &["power"],
    )
    .unwrap();
    assert_eq!(
        state(&core, false)["awake"]["reason"],
        "Build",
        "a new hold replaces the one before"
    );
    act(&core, json!({ "act": "allow-sleep" }), &["power"]).unwrap();
    assert!(state(&core, false).get("awake").is_none());
    assert_eq!(
        system.calls(),
        [
            Call::Pane(Pane::Focus),
            Call::Awake(Some(60)),
            Call::Awake(Some(30)),
            Call::Awake(None)
        ]
    );
}

fn runs(core: &Core) -> Vec<Value> {
    let scope = json!({ "permission": "data:read", "kinds": ["run"] });
    let query = json!({ "kinds": ["run"], "sort": [{ "field": "startedAt", "dir": "asc" }] });
    let page = call(
        core,
        "desk",
        "data.query",
        json!({ "query": query, "scope": scope }),
    )
    .unwrap();
    page["items"].as_array().unwrap().clone()
}

#[test]
fn a_hold_for_a_run_shows_on_it_and_ends_with_it() {
    let home = home("system-more-run");
    let system = Arc::new(FakeSystem::new());
    let core = core_with(&home, &system, None);
    let deliveries = core.events().subscribe_addressed();
    let id = format!("{SYSTEM}.radios");
    let scope = json!({ "permission": "cmd:invoke", "ids": [id] });
    call(
        &core,
        ERIS,
        "cmd.invoke",
        json!({ "id": id, "args": {}, "scope": scope }),
    )
    .unwrap();
    let invoked = wait_for(&deliveries, "cmd.invoked");
    let run = runs(&core)[0]["id"].as_str().unwrap().to_owned();

    let hold = json!({ "act": "keep-awake", "reason": "Eris is reading", "run": run });
    act(&core, hold, &["power"]).unwrap();
    assert_eq!(runs(&core)[0]["awake"], "Eris is reading");
    assert_eq!(state(&core, false)["awake"]["run"], run.as_str());

    let answer = json!({ "invocationId": invoked.data()["invocationId"], "result": {} });
    call(&core, SYSTEM, "cmd.answer", answer).unwrap();
    assert_eq!(runs(&core)[0]["state"], "done");
    assert!(runs(&core)[0].get("awake").is_none());
    assert!(state(&core, false).get("awake").is_none());
    assert_eq!(system.calls().last(), Some(&Call::Awake(None)));
}

/// Run a turn of `line`, doing every invocation of the System app's radio commands as the app does
/// and answering every approval with `answer`; the approvals that were asked.
fn turn(core: &Core, deliveries: &Receiver<Delivery>, line: &str, answer: &str) -> Vec<Value> {
    let params = json!({ "text": line, "scope": { "permission": "brain:converse" } });
    let turn = call(core, "desk", "brain.say", params).unwrap()["turnId"].clone();
    let mut asked = Vec::new();
    std::thread::scope(|threads| {
        loop {
            let delivery = deliveries
                .recv_timeout(Duration::from_secs(10))
                .expect("a delivery");
            let event = serde_json::to_value(delivery.event).unwrap();
            let (name, data) = (event["event"].as_str().unwrap_or(""), event["data"].clone());
            match name {
                "cmd.invoked" => {
                    threads.spawn(move || {
                        let invocation = data["invocationId"].as_str().unwrap();
                        let radio = data["id"]
                            .as_str()
                            .unwrap()
                            .trim_start_matches("endue.system.");
                        let mut fields = json!({ "invocationId": invocation });
                        fields[radio] = data["args"]["on"].clone();
                        let done = set(core, fields, &["radios"]);
                        let answered = match done {
                            Ok(result) => json!({ "invocationId": invocation, "result": result }),
                            Err(e) => json!({ "invocationId": invocation,
                                "error": { "code": "failed", "message": e.message } }),
                        };
                        call(core, SYSTEM, "cmd.answer", answered).unwrap();
                    });
                }
                "perm.approval" => {
                    let params = json!({ "approvalId": data["approvalId"], "answer": answer,
                        "scope": manage() });
                    call(core, "desk", "perm.approve", params).unwrap();
                    asked.push(data);
                }
                "brain.turn" if data["turnId"] == turn && data["kind"] == "completed" => break,
                "brain.turn" if data["turnId"] == turn && data["kind"] == "error" => {
                    panic!("the turn failed: {data}")
                }
                _ => {}
            }
        }
    });
    asked
}

const WIFI_OFF: &str = "tool endue_system_wifi as eris: {\"on\": false}";
const BLUETOOTH_ON: &str = "tool endue_system_bluetooth as eris: {\"on\": true}";

#[test]
fn a_radio_waits_once_per_turn_unless_the_line_names_it() {
    let echo = Echo::start();
    let home = home("system-more-radio");
    let system = Arc::new(FakeSystem::new());
    let brain = Arc::new(HttpBrain::new(echo.url()).unwrap());
    let core = Arc::new(core_with(
        &home,
        &system,
        Some(Brains::default().with_endue(brain)),
    ));
    core.route_tools();
    let deliveries = core.events().subscribe_addressed();

    // The person names Wi-Fi: no card.
    let named = format!("tool: 와이파이 꺼 줘\n{WIFI_OFF}");
    assert!(turn(&core, &deliveries, &named, "deny").is_empty());
    assert_eq!(system.calls(), [Call::Wifi(false)]);

    // Unnamed: one card for the turn, then the next radio in the turn passes. Endue AI answers over
    // the network, so the Wi-Fi-off card says Eris stops answering.
    let both = format!("{WIFI_OFF}\n{BLUETOOTH_ON}");
    let asked = turn(&core, &deliveries, &both, "once");
    assert_eq!(asked.len(), 1, "{asked:?}");
    assert_eq!(
        (asked[0]["action"].clone(), asked[0]["target"].clone()),
        (json!("system.act"), json!("wifi-off"))
    );
    assert_eq!(asked[0]["preview"]["kind"], "input");
    assert!(
        asked[0]["preview"]["text"]
            .as_str()
            .unwrap()
            .contains("stops answering")
    );
    assert_eq!(
        system.calls()[1..],
        [Call::Wifi(false), Call::Bluetooth(true)]
    );

    // Denied: nothing changes.
    let asked = turn(&core, &deliveries, BLUETOOTH_ON, "deny");
    assert_eq!(asked[0]["target"], "bluetooth-on");
    assert!(asked[0].get("preview").is_none());
    assert_eq!(system.calls().len(), 3);
}

#[test]
fn a_local_brains_wifi_card_says_nothing_more() {
    let echo = Echo::start();
    let home = home("system-more-local");
    let system = Arc::new(FakeSystem::new());
    let brain = Arc::new(HttpBrain::new(echo.url()).unwrap());
    let core = Arc::new(core_with(&home, &system, None).with_brain(brain, Default::default()));
    core.route_tools();
    let deliveries = core.events().subscribe_addressed();
    let asked = turn(&core, &deliveries, WIFI_OFF, "once");
    assert_eq!(asked[0]["target"], "wifi-off");
    assert!(asked[0].get("preview").is_none());
    assert_eq!(system.calls(), [Call::Wifi(false)]);
}

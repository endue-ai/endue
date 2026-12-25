//! Acceptance tests of #1097: system.* on desk-sys's `FakeSystem` (ADR 0465). Reading needs
//! system:read; each change and act needs system:control naming its group, and a grant of one
//! group covers no other; an agent's restart, shut-down and log-out wait for the person's approval,
//! its sleep and lock do not. Nothing here touches this computer.

mod support;

use std::fs;
use std::path::Path;
use std::sync::Arc;

use desk_bridge::ErrorCode;
use desk_core::Core;
use desk_sys::system::fake::{Call, FakeSystem};
use desk_sys::system::{Act, Appearance, Power, Shot};
use serde_json::{Value, json};
use support::*;

const APP: &str = "example.system";
const MIRA: &str = "agent:mira";

fn core(home: &Path, system: &Arc<FakeSystem>) -> Core {
    let init = home.join("init.yaml");
    fs::write(&init, "").unwrap();
    let core = Core::new(roots(home))
        .with_prompter(NeverAsk)
        .with_init_file(init)
        .with_system(Arc::clone(system) as _);
    grant(&core, "desk", manage());
    core
}

fn read() -> Value {
    json!({ "permission": "system:read" })
}

fn control(groups: &[&str]) -> Value {
    json!({ "permission": "system:control", "groups": groups })
}

fn act(core: &Core, caller: &str, act: &str, groups: &[&str]) -> Result<Value, ErrorCode> {
    let params = json!({ "act": act, "scope": control(groups) });
    call(core, caller, "system.act", params).map_err(|e| e.code)
}

#[test]
fn system_read_needs_system_read() {
    let home = home("system-read");
    let power = Power {
        battery: true,
        charge: Some(64),
        charging: Some(false),
        minutes_left: Some(190),
    };
    let system = Arc::new(FakeSystem::new().with_power(power));
    let core = core(&home, &system);
    let params = json!({ "scope": read() });

    let denied = call(&core, APP, "system.state", params.clone()).unwrap_err();
    assert_eq!(denied.code, ErrorCode::PermissionDenied);

    grant(&core, APP, read());
    let state = call(&core, APP, "system.state", params).unwrap();
    assert_eq!(
        state,
        json!({
            "volume": 50,
            "muted": false,
            "appearance": "light",
            "power": { "battery": true, "charge": 64, "charging": false, "minutesLeft": 190 },
            "brightness": 70,
            "focus": false,
            "outputs": { "current": "BuiltInSpeakerDevice", "devices": [
                { "id": "BuiltInSpeakerDevice", "name": "MacBook Pro Speakers" },
                { "id": "AirPods-UID", "name": "AirPods" } ] },
            "microphones": { "current": "BuiltInMicrophoneDevice", "devices": [
                { "id": "BuiltInMicrophoneDevice", "name": "MacBook Pro Microphone" },
                { "id": "AirPods-UID:input", "name": "AirPods" } ] },
            "inputVolume": 75,
            "inputSources": { "current": "com.apple.keylayout.ABC", "sources": [
                { "id": "com.apple.keylayout.ABC", "name": "ABC" },
                { "id": "com.apple.inputmethod.Korean.2SetKorean", "name": "2-Set Korean" } ] }
        })
    );
    // system:read changes nothing.
    let set = json!({ "volume": 30, "scope": control(&["sound"]) });
    let denied = call(&core, APP, "system.set", set).unwrap_err();
    assert_eq!(denied.code, ErrorCode::PermissionDenied);
    assert!(system.calls().is_empty());
}

#[test]
fn each_act_needs_its_group() {
    let home = home("system-groups");
    let system = Arc::new(FakeSystem::new());
    let core = core(&home, &system);
    grant(&core, APP, control(&["sound"]));

    let set = |params: Value| call(&core, APP, "system.set", params);
    let state = set(json!({ "volume": 30, "muted": true, "scope": control(&["sound"]) })).unwrap();
    assert_eq!(
        (state["volume"].clone(), state["muted"].clone()),
        (json!(30), json!(true))
    );
    let out_of_range = set(json!({ "volume": 101, "scope": control(&["sound"]) })).unwrap_err();
    assert_eq!(out_of_range.code, ErrorCode::InvalidParams);
    let nothing = set(json!({ "scope": control(&["sound"]) })).unwrap_err();
    assert_eq!(nothing.code, ErrorCode::InvalidParams);

    // A scope that leaves out the group a field is in is denied, naming the group it needs.
    let unnamed = set(json!({ "appearance": "dark", "scope": control(&["sound"]) })).unwrap_err();
    assert_eq!(unnamed.code, ErrorCode::PermissionDenied);
    let needed = json!(unnamed.permission.unwrap());
    assert_eq!(needed["groups"], json!(["sound", "appearance"]));
    // A grant of sound does not cover appearance, display, session or power.
    let dark = json!({ "appearance": "dark", "scope": control(&["appearance"]) });
    assert_eq!(
        set(dark.clone()).unwrap_err().code,
        ErrorCode::PermissionDenied
    );
    for (one, group) in [
        ("sleep-display", "display"),
        ("screenshot", "display"),
        ("lock", "session"),
        ("log-out", "session"),
        ("sleep", "power"),
        ("restart", "power"),
        ("shut-down", "power"),
    ] {
        assert_eq!(
            act(&core, APP, one, &[group]),
            Err(ErrorCode::PermissionDenied)
        );
        assert_eq!(
            act(&core, APP, one, &["sound"]),
            Err(ErrorCode::PermissionDenied)
        );
    }
    assert_eq!(system.calls(), [Call::Volume(30), Call::Muted(true)]);

    // Each group, once granted, covers its own.
    grant(&core, APP, control(&["appearance"]));
    assert_eq!(set(dark).unwrap()["appearance"], "dark");
    grant(&core, APP, control(&["display", "session", "power"]));
    for (one, group) in [
        ("sleep-display", "display"),
        ("lock", "session"),
        ("sleep", "power"),
        ("restart", "power"),
        ("shut-down", "power"),
        ("log-out", "session"),
    ] {
        assert_eq!(act(&core, APP, one, &[group]), Ok(json!({ "done": true })));
    }
    let shot = home.join("screen.png");
    let to_file =
        json!({ "act": "screenshot", "to": "~/screen.png", "scope": control(&["display"]) });
    call(&core, APP, "system.act", to_file).unwrap();
    let relative =
        json!({ "act": "screenshot", "to": "screen.png", "scope": control(&["display"]) });
    let relative = call(&core, APP, "system.act", relative).unwrap_err();
    assert_eq!(relative.code, ErrorCode::InvalidParams);
    assert_eq!(
        system.acts(),
        [
            Act::SleepDisplay,
            Act::Lock,
            Act::Sleep,
            Act::Restart,
            Act::ShutDown,
            Act::LogOut,
            Act::Screenshot(Shot::File(shot)),
        ]
    );
    assert_eq!(system.calls()[2], Call::Appearance(Appearance::Dark));
}

#[test]
fn power_and_session_acts_are_irreversible_for_agents() {
    let home = home("system-agents");
    let system = Arc::new(FakeSystem::new());
    let core = core(&home, &system);
    let deliveries = core.events().subscribe_addressed();
    grant(&core, MIRA, control(&["session", "power"]));

    // Sleep and lock run at once, with no card.
    assert!(act(&core, MIRA, "sleep", &["power"]).is_ok());
    assert!(act(&core, MIRA, "lock", &["session"]).is_ok());
    assert!(named(&deliveries, "perm.approval").is_empty());

    for (one, group, done) in [
        ("restart", "power", Act::Restart),
        ("shut-down", "power", Act::ShutDown),
        ("log-out", "session", Act::LogOut),
    ] {
        let before = system.acts().len();
        let (approval, answer) = held(&core, &deliveries, "once", || {
            act(&core, MIRA, one, &[group])
        });
        assert_eq!(approval.data()["action"], "system.act");
        assert_eq!(approval.data()["target"], one);
        assert!(approval.data().get("always").is_none());
        assert_eq!(answer, Ok(json!({ "done": true })));
        assert_eq!(system.acts()[before..], [done]);
    }

    // Denied, nothing happens.
    let before = system.acts().len();
    let (_, answer) = held(&core, &deliveries, "deny", || {
        act(&core, MIRA, "restart", &["power"])
    });
    assert!(answer.is_err());
    assert_eq!(system.acts().len(), before);
}

#[test]
fn a_desk_given_no_system_answers_unsupported() {
    let home = home("system-none");
    let core = Core::new(roots(&home)).with_prompter(NeverAsk);
    grant(&core, APP, read());
    let none = call(&core, APP, "system.state", json!({ "scope": read() })).unwrap_err();
    assert_eq!(none.code, ErrorCode::Unsupported);
}

#[test]
fn system_state_says_how_much_disk_is_free() {
    // #1273 (ADR 0625): the state carries the free space on the disk that holds the home folder,
    // through the generated type, and leaves it out where the system cannot read it.
    use desk_sys::system::Disk;
    let home = home("system-disk");
    let disk = Disk {
        free: 21_474_836_480,
        total: 494_384_795_648,
    };
    let system = Arc::new(FakeSystem::new().with_disk(disk));
    let core = core(&home, &system);
    grant(&core, APP, read());
    let state = call(&core, APP, "system.state", json!({ "scope": read() })).unwrap();
    assert_eq!(
        state["disk"],
        json!({ "free": 21_474_836_480_u64, "total": 494_384_795_648_u64 })
    );
    let typed: desk_bridge::SystemState = serde_json::from_value(state).unwrap();
    assert_eq!(typed.disk.map(|d| d.free), Some(21_474_836_480));

    let unread = Arc::new(FakeSystem::new());
    let core = self::core(&home, &unread);
    grant(&core, APP, read());
    let state = call(&core, APP, "system.state", json!({ "scope": read() })).unwrap();
    assert!(state.get("disk").is_none(), "{state}");
}

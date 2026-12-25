//! Acceptance tests of #1324 (ADR 0660) on desk-sys's `FakeSystem`: system.* reads and picks the
//! sound output device and the keyboard input source and presses the media keys, each in its group;
//! the microphone and how loud it hears are the sound group's too (ADR 0931);
//! what the system has no way for is `unsupported` naming its pane; and each new command of the
//! built-in System app is offered to Eris and runs with no card. Nothing here touches this computer.

mod support;

use std::fs;
use std::path::Path;
use std::sync::Arc;

use desk_bridge::ErrorCode;
use desk_core::Core;
use desk_sys::system::fake::{Call, FakeSystem};
use serde_json::{Value, json};
use support::*;

const APP: &str = "example.system";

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

const KOREAN: &str = "com.apple.inputmethod.Korean.2SetKorean";

/// #1324 (ADR 0660): the output device is the sound group, the input source the appearance group,
/// and the media keys the sound group; an id the system does not list is `not_found`; what the
/// system has no way for is `unsupported` naming its pane, and the new panes open in their groups.
#[test]
fn the_output_the_input_source_and_the_media_keys_are_in_their_groups() {
    use desk_sys::system::{Media, Pane};
    let home = home("system-devices");
    let system = Arc::new(FakeSystem::new());
    let core = core(&home, &system);
    grant(&core, APP, control(&["sound"]));
    let set = |params: Value| call(&core, APP, "system.set", params);

    let source = json!({ "inputSource": KOREAN, "scope": control(&["sound"]) });
    let denied = set(source).unwrap_err();
    assert_eq!(denied.code, ErrorCode::PermissionDenied);
    assert_eq!(
        json!(denied.permission.unwrap())["groups"],
        json!(["sound", "appearance"])
    );
    let after = set(json!({ "output": "AirPods-UID", "scope": control(&["sound"]) })).unwrap();
    assert_eq!(after["outputs"]["current"], "AirPods-UID");
    let nowhere = set(json!({ "output": "Nowhere", "scope": control(&["sound"]) })).unwrap_err();
    assert_eq!(nowhere.code, ErrorCode::NotFound);
    grant(&core, APP, control(&["appearance"]));
    let source = json!({ "inputSource": KOREAN, "scope": control(&["appearance"]) });
    assert_eq!(set(source).unwrap()["inputSources"]["current"], KOREAN);

    for key in ["play-pause", "next", "previous"] {
        assert_eq!(
            act(&core, APP, key, &["display"]),
            Err(ErrorCode::PermissionDenied)
        );
        assert_eq!(
            act(&core, APP, key, &["sound"]),
            Ok(json!({ "done": true }))
        );
    }
    let stray = json!({ "act": "next", "pane": "sound", "scope": control(&["sound"]) });
    let stray = call(&core, APP, "system.act", stray).unwrap_err();
    assert_eq!(stray.code, ErrorCode::InvalidParams);
    assert_eq!(
        system.calls(),
        [
            Call::Output("AirPods-UID".into()),
            Call::InputSource(KOREAN.into()),
            Call::Media(Media::PlayPause),
            Call::Media(Media::Next),
            Call::Media(Media::Previous),
        ]
    );

    // A system with no way: absent from the state, unsupported naming the pane, nothing changed.
    let lacking = Arc::new(
        FakeSystem::new()
            .lacking("outputs")
            .lacking("set_output")
            .lacking("set_input_source")
            .lacking("media"),
    );
    let other = home.join("lacking");
    fs::create_dir_all(&other).unwrap();
    let core = self::core(&other, &lacking);
    grant(&core, APP, read());
    grant(&core, APP, control(&["sound", "appearance", "power"]));
    let state = call(&core, APP, "system.state", json!({ "scope": read() })).unwrap();
    assert!(state.get("outputs").is_none() && state.get("inputSources").is_some());
    for (params, pane) in [
        (json!({ "output": "AirPods-UID" }), "sound"),
        (json!({ "inputSource": KOREAN }), "keyboard"),
    ] {
        let mut params = params;
        params["scope"] = control(&["sound", "appearance"]);
        let none = call(&core, APP, "system.set", params).unwrap_err();
        assert_eq!(none.code, ErrorCode::Unsupported);
        assert!(
            none.message.contains(&format!("pane: {pane}")),
            "{}",
            none.message
        );
    }
    let none = call(
        &core,
        APP,
        "system.act",
        json!({ "act": "play-pause", "scope": control(&["sound"]) }),
    );
    assert!(none.unwrap_err().message.contains("pane: sound"));
    for (pane, group) in [
        ("sound", "sound"),
        ("keyboard", "appearance"),
        ("battery", "power"),
    ] {
        let params =
            json!({ "act": "open-settings", "pane": pane, "scope": control(&["session"]) });
        let outside = call(&core, APP, "system.act", params).unwrap_err();
        assert_eq!(outside.code, ErrorCode::PermissionDenied);
        let params = json!({ "act": "open-settings", "pane": pane, "scope": control(&[group]) });
        call(&core, APP, "system.act", params).unwrap();
    }
    assert_eq!(
        lacking.calls(),
        [
            Call::Pane(Pane::Sound),
            Call::Pane(Pane::Keyboard),
            Call::Pane(Pane::Battery)
        ]
    );
}

/// ADR 0931: the microphone and its volume are the sound group's, the microphone first when both come;
/// a level over 100 is `invalid_params` and changes nothing; an id the system does not list is
/// `not_found`; what it has no way for is absent from the state and `unsupported` naming its pane.
#[test]
fn the_microphone_and_how_loud_it_hears_are_the_sound_groups() {
    use desk_sys::system::Pane;
    let home = home("system-microphone");
    let system = Arc::new(FakeSystem::new());
    let core = core(&home, &system);
    grant(&core, APP, read());
    grant(&core, APP, control(&["appearance"]));
    let state = call(&core, APP, "system.state", json!({ "scope": read() })).unwrap();
    assert_eq!(
        state["microphones"]["current"], "BuiltInMicrophoneDevice",
        "{state}"
    );
    let names: Vec<&Value> = state["microphones"]["devices"]
        .as_array()
        .unwrap()
        .iter()
        .map(|device| &device["name"])
        .collect();
    assert_eq!(names, ["MacBook Pro Microphone", "AirPods"]);
    assert_eq!(state["inputVolume"], 75);

    let set = |params: Value| call(&core, APP, "system.set", params);
    let airpods = "AirPods-UID:input";
    let denied = set(json!({ "microphone": airpods, "scope": control(&["appearance"]) }));
    let denied = denied.unwrap_err();
    assert_eq!(denied.code, ErrorCode::PermissionDenied);
    assert_eq!(
        json!(denied.permission.unwrap())["groups"],
        json!(["appearance", "sound"])
    );
    grant(&core, APP, control(&["sound"]));
    let sound = control(&["sound"]);
    let both = json!({ "inputVolume": 0, "microphone": airpods, "scope": sound });
    let after = set(both).unwrap();
    assert_eq!(after["microphones"]["current"], airpods);
    assert_eq!(after["inputVolume"], 0);
    let loud = set(json!({ "inputVolume": 101, "microphone": airpods, "scope": sound }));
    assert_eq!(loud.unwrap_err().code, ErrorCode::InvalidParams);
    let nowhere = set(json!({ "microphone": "AirPods-UID", "scope": sound })).unwrap_err();
    assert_eq!(
        nowhere.code,
        ErrorCode::NotFound,
        "a speaker is no microphone"
    );
    assert_eq!(
        system.calls(),
        [Call::Microphone(airpods.into()), Call::InputVolume(0)]
    );

    // A microphone with no level of its own, on a system that does not pick one either.
    let lacking = Arc::new(
        FakeSystem::new()
            .lacking("microphones")
            .lacking("set_microphone")
            .lacking("input_volume")
            .lacking("set_input_volume"),
    );
    let other = home.join("lacking");
    fs::create_dir_all(&other).unwrap();
    let core = self::core(&other, &lacking);
    grant(&core, APP, read());
    grant(&core, APP, control(&["sound"]));
    let state = call(&core, APP, "system.state", json!({ "scope": read() })).unwrap();
    assert!(state.get("microphones").is_none() && state.get("inputVolume").is_none());
    assert!(state.get("outputs").is_some());
    for mut params in [
        json!({ "microphone": airpods }),
        json!({ "inputVolume": 40 }),
    ] {
        params["scope"] = sound.clone();
        let none = call(&core, APP, "system.set", params).unwrap_err();
        assert_eq!(none.code, ErrorCode::Unsupported);
        assert!(none.message.contains("pane: sound"), "{}", none.message);
    }
    let pane = json!({ "act": "open-settings", "pane": "sound", "scope": sound });
    call(&core, APP, "system.act", pane).unwrap();
    assert_eq!(lacking.calls(), [Call::Pane(Pane::Sound)]);
}

/// #1324: each new command of the built-in System app is offered to Eris and runs at its tier: a
/// pick or a media key is a change she makes with no card (the app's notice offers Undo), and what
/// the system has no way for changes nothing.
#[test]
fn eris_is_offered_each_new_command_and_none_waits() {
    let home = home("system-devices-eris");
    let system = Arc::new(FakeSystem::new());
    let core = core(&home, &system);
    grant(&core, "desk", json!({ "permission": "app:manage" }));
    let app = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../apps/system");
    assert!(core.install_app(&app, true).built_in);
    set_enabled(&core, "endue.system", true);
    let all = [
        "sound",
        "appearance",
        "display",
        "session",
        "power",
        "radios",
        "focus",
    ];
    grant(&core, "endue.system", control(&all));
    let deliveries = core.events().subscribe_addressed();

    let every = json!({ "permission": "cmd:invoke", "ids": ["*"] });
    grant(&core, "desk", every.clone());
    let names = [
        "output",
        "microphone",
        "mic-volume",
        "input-source",
        "play-pause",
        "next",
        "previous",
        "keyboard-backlight",
        "night-shift",
        "true-tone",
        "low-power",
    ];
    for name in names {
        let id = format!("endue.system.{name}");
        let title = json!({ "id": id, "title": name });
        call(&core, "endue.system", "cmd.register", title).unwrap();
    }
    let listed = call(&core, "desk", "cmd.list", json!({ "scope": every })).unwrap();
    for name in names {
        let id = format!("endue.system.{name}");
        let found = listed["commands"]
            .as_array()
            .unwrap()
            .iter()
            .find(|c| c["id"] == id);
        let found = found.unwrap_or_else(|| panic!("{id} is listed"));
        assert_eq!(found["agent"], true, "{id}");
        assert!(found.get("irreversible").is_none(), "{id}");
        let scope = json!({ "permission": "cmd:invoke", "ids": [id] });
        let args = match name {
            "output" => json!({ "id": "AirPods-UID" }),
            "input-source" => json!({ "id": KOREAN }),
            "microphone" => json!({ "id": "AirPods-UID:input" }),
            "keyboard-backlight" | "mic-volume" => json!({ "level": 40 }),
            "night-shift" | "true-tone" | "low-power" => json!({ "on": true }),
            _ => json!({}),
        };
        let params = json!({ "id": id, "args": args, "scope": scope });
        call(&core, "agent:eris", "cmd.invoke", params).unwrap();
        assert_eq!(wait_for(&deliveries, "cmd.invoked").data()["id"], id);
    }
    assert!(named(&deliveries, "perm.approval").is_empty());

    // What the app does for them: the picks and the keys, as endue.system, with no card either.
    let as_app = |method: &str, params: Value| call(&core, "endue.system", method, params);
    as_app(
        "system.set",
        json!({ "output": "AirPods-UID", "scope": control(&["sound"]) }),
    )
    .unwrap();
    let source = json!({ "inputSource": KOREAN, "scope": control(&["appearance"]) });
    as_app("system.set", source).unwrap();
    for key in ["play-pause", "next", "previous"] {
        as_app(
            "system.act",
            json!({ "act": key, "scope": control(&["sound"]) }),
        )
        .unwrap();
    }
    assert!(named(&deliveries, "perm.approval").is_empty());
    assert_eq!(system.calls().len(), 5);
}

//! A shortcut that stands in for a setting the system offers no way for (ADR 0900): what it stands in
//! for and what it does to it is the person's choice, told in the list and to who may run it. The
//! System app runs it for whoever asked, so an agent's ask waits for the person as the shortcut's own
//! tier says, whatever the app may run. Everything runs on desk-sys's `FakeShortcuts`.

mod support;

use std::path::Path;
use std::sync::Arc;
use std::sync::mpsc::Receiver;

use desk_core::{Core, Delivery};
use desk_sys::shortcuts::fake::{FakeShortcuts, Run};
use serde_json::{Value, json};
use support::*;

const APP: &str = "endue.shortcuts";
const SYSTEM: &str = "endue.system";
const ERIS: &str = "agent:eris";
const WARM: &str = "0A1B2C3D-4E5F-6071-8293-A4B5C6D7E8F9";
const WARM_RUN: &str = "desk.shortcuts.run-0a1b2c3d";
const QUIET: &str = "11111111-2222-3333-4444-555555555555";
const QUIET_RUN: &str = "desk.shortcuts.run-11111111";
const LIST: &str = "desk.shortcuts.list";

/// A desk with the two built-in apps on a Mac's `shortcuts`, started.
fn desk(tag: &str) -> (Arc<Core>, Receiver<Delivery>, Arc<FakeShortcuts>) {
    let shortcuts = Arc::new(FakeShortcuts::new(&[
        (WARM, "따뜻한 화면"),
        (QUIET, "Quiet"),
    ]));
    let home = home(tag);
    let core = Core::new(roots(&home))
        .with_prompter(NeverAsk)
        .with_shortcuts(Arc::clone(&shortcuts) as _);
    for permission in [manage(), app_manage()] {
        grant(&core, "desk", permission);
    }
    for app in ["shortcuts", "system"] {
        let folder = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../apps");
        assert!(core.install_app(&folder.join(app), true).built_in);
    }
    let deliveries = core.events().subscribe_addressed();
    let core = Arc::new(core);
    core.start_connectors();
    (core, deliveries, shortcuts)
}

fn choose(core: &Core, chosen: Value) {
    let params = json!({ "key": "chosen", "value": chosen });
    call(core, APP, "settings.set", params).unwrap();
}

/// `WARM` in `tier`, standing in for `control` by doing `does` to it.
fn warm(tier: &str, control: Value, does: Value) -> Value {
    json!([{ "id": WARM, "name": "따뜻한 화면", "tier": tier, "control": control, "does": does }])
}

/// `id` run by the System app on `made_for`'s word; `desk` is the person, on the app's own page.
fn through_system(
    core: &Core,
    id: &str,
    args: Value,
    made_for: &str,
) -> Result<String, desk_bridge::BridgeError> {
    let scope = json!({ "permission": "cmd:invoke", "ids": [id] });
    let mut params = json!({ "id": id, "args": args, "scope": scope });
    if made_for != "desk" {
        params["onBehalfOf"] = json!(made_for);
    }
    let started = call(core, SYSTEM, "cmd.invoke", params)?;
    Ok(started["invocationId"].as_str().unwrap().to_owned())
}

fn answered(deliveries: &Receiver<Delivery>, invocation: &str) -> Value {
    loop {
        let seen = wait_for(deliveries, "cmd.answered");
        if seen.data()["invocationId"] == invocation {
            return seen.data().clone();
        }
    }
}

fn listed(core: &Core, deliveries: &Receiver<Delivery>, args: Value) -> Value {
    let invocation = through_system(core, LIST, args, ERIS).unwrap();
    let answer = answered(deliveries, &invocation);
    assert_eq!(answer["ok"], true, "{answer}");
    answer["result"]["shortcuts"].clone()
}

fn described(core: &Core, id: &str) -> String {
    let scope = json!({ "permission": "cmd:invoke", "ids": ["*"] });
    grant(core, "desk", scope.clone());
    let all = call(core, "desk", "cmd.list", json!({ "scope": scope })).unwrap();
    let commands = all["commands"].as_array().unwrap();
    let found = commands.iter().find(|c| c["id"] == id).unwrap();
    found["description"].as_str().unwrap().to_owned()
}

#[test]
fn the_list_says_what_a_chosen_shortcut_stands_in_for() {
    let (core, deliveries, _) = desk("stand-in-list");
    choose(&core, warm("now", json!("night-shift"), json!("input")));
    let mine = json!({ "id": WARM, "name": "따뜻한 화면", "command": WARM_RUN, "tier": "now",
        "phrases": [], "control": "night-shift", "does": "input" });
    // Only the chosen ones, or every one on this computer.
    assert_eq!(
        listed(&core, &deliveries, json!({ "chosen": true })),
        json!([mine])
    );
    let all = listed(&core, &deliveries, json!({}));
    assert_eq!(all, json!([mine, { "id": QUIET, "name": "Quiet" }]));
    assert_eq!(listed(&core, &deliveries, json!({ "chosen": false })), all);
    let text = described(&core, WARM_RUN);
    assert!(text.contains("endue.system.night-shift"), "{text}");
    assert!(text.contains("its input says"), "{text}");

    // Taken back, nothing of it is left.
    choose(&core, warm("now", json!(null), json!(null)));
    let left = listed(&core, &deliveries, json!({ "chosen": true }));
    assert!(left[0].get("control").is_none(), "{left}");
    assert!(!described(&core, WARM_RUN).contains("stands in"));
}

#[test]
fn what_is_done_to_a_setting_is_never_guessed() {
    let (core, deliveries, _) = desk("stand-in-odd");
    let odd = [
        (json!("night-shift"), json!("toggle")),
        (json!("night-shift"), json!(null)),
        (json!(""), json!("on")),
        (json!("Night Shift"), json!("on")),
        (json!("../lock"), json!("on")),
        (json!("a".repeat(41)), json!("on")),
        (json!(["focus"]), json!("on")),
    ];
    for (control, does) in odd {
        choose(&core, warm("ask", control.clone(), does.clone()));
        let shortcuts = listed(&core, &deliveries, json!({ "chosen": true }));
        assert_eq!(shortcuts[0]["command"], WARM_RUN, "still chosen");
        assert!(shortcuts[0].get("control").is_none(), "{control} {does}");
        assert!(shortcuts[0].get("does").is_none(), "{control} {does}");
    }
}

#[test]
fn it_runs_for_who_asked_in_the_tier_the_person_gave_it() {
    let (core, deliveries, shortcuts) = desk("stand-in-tier");
    let quiet = json!({ "id": QUIET, "name": "Quiet", "tier": "now", "control": "focus",
        "does": "on" });
    let ask = warm("ask", json!("night-shift"), json!("input"));
    choose(&core, json!([ask[0], quiet]));

    // Now: no card, on Eris's word or the person's.
    for asker in [ERIS, "desk"] {
        let invocation = through_system(&core, QUIET_RUN, json!({}), asker).unwrap();
        assert_eq!(answered(&deliveries, &invocation)["ok"], true);
    }
    assert!(named(&deliveries, "perm.approval").is_empty());

    // Ask: the app may run it, yet Eris's ask waits for the person, who hears of her and not of it.
    let on = json!({ "input": "on" });
    let (approval, invoked) = held(&core, &deliveries, "once", || {
        through_system(&core, WARM_RUN, on.clone(), ERIS)
    });
    assert_eq!(approval.data()["target"], WARM_RUN);
    assert_eq!(approval.data()["caller"], ERIS);
    answered(&deliveries, &invoked.unwrap());
    let (_, denied) = held(&core, &deliveries, "deny", || {
        through_system(&core, WARM_RUN, json!({ "input": "off" }), ERIS)
    });
    assert!(denied.is_err());

    // The person's own ask, on the System page, waits for nobody.
    let invocation = through_system(&core, WARM_RUN, json!({ "input": "off" }), "desk").unwrap();
    assert_eq!(answered(&deliveries, &invocation)["ok"], true);
    let ran = |id: &str, input: Option<&str>| Run {
        id: id.to_owned(),
        input: input.map(str::to_owned),
    };
    let quiet = ran(QUIET, None);
    let warm = |input| ran(WARM, Some(input));
    assert_eq!(
        shortcuts.runs(),
        [quiet.clone(), quiet, warm("on"), warm("off")]
    );

    // An app that may not run shortcuts gets none through the System app either.
    let refused = through_system(&core, QUIET_RUN, json!({}), "example.nosy").unwrap_err();
    assert_eq!(refused.code, desk_bridge::ErrorCode::PermissionDenied);
    assert_eq!(shortcuts.runs().len(), 4);
}

#[test]
fn a_computer_without_shortcuts_says_so_when_only_the_chosen_are_asked() {
    let home = home("stand-in-none");
    let core = Core::new(roots(&home)).with_prompter(NeverAsk);
    for permission in [manage(), app_manage()] {
        grant(&core, "desk", permission);
    }
    let folder = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../apps/system");
    core.install_app(&folder, true);
    let deliveries = core.events().subscribe_addressed();
    let core = Arc::new(core);
    core.start_connectors();
    let invocation = through_system(&core, LIST, json!({ "chosen": true }), ERIS).unwrap();
    let answer = answered(&deliveries, &invocation);
    assert_eq!(answer["ok"], false, "{answer}");
}

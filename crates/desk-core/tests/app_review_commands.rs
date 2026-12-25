//! The commands of an app Eris makes, once it may reach outside (#2016, ADR 0949): an agent's call
//! stops at the review while it waits, with words that say so, and raises it; after Don't allow it
//! is refused without one; once allowed it runs. A command of an app that reaches out is registered
//! irreversible unless its manifest marks it read-only, whatever the page's cmd.register says, so
//! an agent's call of it waits for the person as the approval level says.

mod made;

use std::fs;

use desk_bridge::ErrorCode;
use made::*;
use serde_json::{Value, json};

const SHARE: &str = "local.weather.share";

/// The desk may run the app's commands, as the person does from the palette.
fn person_runs(core: &desk_core::Core) {
    made::support::grant(
        core,
        RUNTIME,
        json!({ "permission": "cmd:invoke", "ids": ["local.weather.*"] }),
    );
}

/// The registered command `id`, as cmd.list answers it.
fn listed_command(core: &desk_core::Core, id: &str) -> Value {
    let scope = json!({ "permission": "cmd:invoke", "ids": ["local.weather.*"] });
    let commands = call(core, RUNTIME, "cmd.list", json!({ "scope": scope })).unwrap();
    commands["commands"]
        .as_array()
        .unwrap()
        .iter()
        .find(|c| c["id"] == id)
        .cloned()
        .unwrap_or_else(|| panic!("{id} is registered"))
}

/// The review comes out; the desk answers it.
fn review(
    core: &desk_core::Core,
    deliveries: &std::sync::mpsc::Receiver<desk_core::Delivery>,
    allow: bool,
) {
    let prompt = wait_for(deliveries, "perm.prompt");
    assert!(prompt.data()["review"].is_object());
    answer(core, &prompt.data()["promptId"], allow).unwrap();
}

#[test]
fn an_agents_call_stops_at_the_review_and_raises_it() {
    let home = home("review-agent");
    let (core, deliveries) = desk(&home);
    let permissions = json!([hosts(&["api.open-meteo.com"])]);
    let commands = json!([command("forecast", reads()), command("share", sends())]);
    save(&core, made(permissions, commands)).unwrap();
    register(&core, &[FORECAST, SHARE]);
    person_runs(&core);
    let waits = invoke(&core, ERIS, FORECAST).unwrap_err();
    assert_eq!(waits.code, ErrorCode::PermissionDenied);
    assert!(waits.message.contains("Weather"), "{}", waits.message);
    assert!(waits.message.contains("review"), "{}", waits.message);
    review(&core, &deliveries, false);
    // Refused, the call is refused without raising the review again.
    let refused = invoke(&core, ERIS, FORECAST).unwrap_err();
    assert_eq!(refused.code, ErrorCode::PermissionDenied);
    assert!(refused.message.contains("Settings"), "{}", refused.message);
    assert_ne!(refused.message, waits.message);
    no_prompt(&deliveries);
    // The person's own run reaches the page, which asks for itself.
    assert!(invoke(&core, RUNTIME, FORECAST).is_ok());
    let params = json!({ "app": APP, "scope": made::support::app_manage() });
    call(&core, RUNTIME, "app.review", params).unwrap();
    review(&core, &deliveries, true);
    assert!(invoke(&core, ERIS, FORECAST).unwrap()["invocationId"].is_string());
}

#[test]
fn a_command_of_an_app_that_reaches_out_is_irreversible_unless_its_manifest_marks_it_read_only() {
    let home = home("review-marks");
    let (core, deliveries) = desk(&home);
    let permissions = json!([hosts(&["api.open-meteo.com"])]);
    let commands = json!([command("forecast", reads()), command("share", sends())]);
    save(&core, made(permissions.clone(), commands)).unwrap();
    // A manifest changed on disk, past app.save, leaves its new command unmarked.
    let unmarked = "local.weather.post";
    let folder = home.join("data/apps").join(APP);
    let mut manifest: Value =
        serde_json::from_str(&fs::read_to_string(folder.join("app.json")).unwrap()).unwrap();
    let all = json!([
        command("forecast", reads()),
        command("share", sends()),
        command("post", json!({}))
    ]);
    manifest["contributes"]["commands"] = all;
    fs::write(folder.join("app.json"), manifest.to_string()).unwrap();
    let (core, deliveries) = {
        drop((core, deliveries));
        desk(&home)
    };
    person_runs(&core);
    // The page cannot mark its own commands read-only.
    for id in [FORECAST, SHARE, unmarked] {
        let params = json!({ "id": id, "title": id, "readOnly": true });
        call(&core, APP, "cmd.register", params).unwrap();
    }
    let forecast = listed_command(&core, FORECAST);
    assert_eq!(forecast["readOnly"], true);
    assert!(forecast.get("irreversible").is_none(), "{forecast}");
    let share = listed_command(&core, SHARE);
    assert_eq!(
        (share["irreversible"].clone(), share["risk"].clone()),
        (json!(true), json!("send"))
    );
    assert!(share.get("readOnly").is_none(), "{share}");
    let post = listed_command(&core, unmarked);
    assert_eq!(post["irreversible"], true);
    assert!(
        post.get("readOnly").is_none() && post.get("risk").is_none(),
        "{post}"
    );
    // Allowed, an agent's call of the read-only one runs; the others wait for the person.
    let params = json!({ "app": APP, "scope": made::support::app_manage() });
    call(&core, RUNTIME, "app.review", params).unwrap();
    review(&core, &deliveries, true);
    assert!(invoke(&core, ERIS, FORECAST).unwrap()["invocationId"].is_string());
    assert!(named(&deliveries, "perm.approval").is_empty());
    for id in [SHARE, unmarked] {
        let (_, denied) =
            made::support::held(&core, &deliveries, "deny", || invoke(&core, ERIS, id));
        assert_eq!(denied.unwrap_err().code, ErrorCode::PermissionDenied);
    }
}

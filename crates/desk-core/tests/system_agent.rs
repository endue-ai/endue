//! Acceptance tests of #1098 (ADR 0470): the built-in `endue.system` runs agents' commands on the
//! computer, naming each invocation in `system.act`, so the act takes the agent's tier. A restart,
//! shut-down or log-out waits for the person at every approval level, once at a time; a lock asked
//! for in the person's own line runs with no card and waits otherwise; another agent is asked for
//! the scope and capped by its allowlist. Everything runs on desk-sys's `FakeSystem`.

mod common;
mod support;

use std::fs;
use std::path::Path;
use std::sync::Arc;
use std::sync::mpsc::Receiver;
use std::time::Duration;

use common::Echo;
use desk_brain_endue::HttpBrain;
use desk_bridge::{BridgeError, ErrorCode};
use desk_core::{BrainOptions, Core, Delivery};
use desk_sys::system::Act;
use desk_sys::system::fake::FakeSystem;
use serde_json::{Value, json};
use support::*;

const SYSTEM: &str = "endue.system";
const ERIS: &str = "agent:eris";
const MIRA: &str = "agent:mira";

fn control(groups: &[&str]) -> Value {
    json!({ "permission": "system:control", "groups": groups })
}

/// A core with the built-in System app on, holding system:control, on `system`; `desk` answers.
fn core_with(home: &Path, system: &Arc<FakeSystem>, init: &str, echo: Option<&Echo>) -> Core {
    let file = home.join("init.yaml");
    fs::write(&file, init).unwrap();
    let mut core = Core::new(roots(home))
        .with_prompter(NeverAsk)
        .with_init_file(file)
        .with_system(Arc::clone(system) as _);
    if let Some(echo) = echo {
        let options = BrainOptions {
            retry: Duration::from_millis(50),
            ..BrainOptions::default()
        };
        core = core.with_brain(Arc::new(HttpBrain::new(echo.url()).unwrap()), options);
    }
    for permission in [
        manage(),
        app_manage(),
        json!({ "permission": "brain:converse" }),
    ] {
        grant(&core, "desk", permission);
    }
    let app = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../apps/system");
    assert!(core.install_app(&app, true).built_in);
    set_enabled(&core, SYSTEM, true);
    grant(&core, SYSTEM, control(&["display", "session", "power"]));
    for act in [
        "lock",
        "sleep",
        "sleep-display",
        "restart",
        "shut-down",
        "log-out",
    ] {
        let id = format!("{SYSTEM}.{act}");
        call(
            &core,
            SYSTEM,
            "cmd.register",
            json!({ "id": id, "title": act }),
        )
        .unwrap();
    }
    core
}

fn invoke(core: &Core, caller: &str, act: &str) -> Result<String, BridgeError> {
    let id = format!("{SYSTEM}.{act}");
    let params =
        json!({ "id": id, "args": {}, "scope": { "permission": "cmd:invoke", "ids": [id] } });
    let started = call(core, caller, "cmd.invoke", params)?;
    Ok(started["invocationId"].as_str().unwrap().to_owned())
}

/// What `endue.system` does with an invocation of one of its acts: system.act naming it.
fn act_for(core: &Core, act: &str, group: &str, invocation: &str) -> Result<Value, BridgeError> {
    let params = json!({ "act": act, "invocationId": invocation, "scope": control(&[group]) });
    call(core, SYSTEM, "system.act", params)
}

fn level(core: &Core, level: &str) {
    let params = json!({ "key": "eris.approvals", "value": level });
    call(core, "desk", "settings.set", params).unwrap();
}

#[test]
fn a_restart_an_agent_asks_for_waits_for_approval() {
    let home = home("system-agent-restart");
    let system = Arc::new(FakeSystem::new());
    let core = core_with(&home, &system, "", None);
    let deliveries = core.events().subscribe_addressed();

    for (lvl, act, group, done) in [
        ("important", "restart", "power", Act::Restart),
        ("every", "shut-down", "power", Act::ShutDown),
        ("never", "log-out", "session", Act::LogOut),
    ] {
        level(&core, lvl);
        let (approval, invoked) = held(&core, &deliveries, "once", || invoke(&core, ERIS, act));
        let data = approval.data();
        assert_eq!(data["action"], "cmd.invoke", "{lvl}");
        assert_eq!(data["target"], format!("{SYSTEM}.{act}"));
        assert!(
            data.get("task").is_none() && data.get("always").is_none(),
            "{data}"
        );
        assert!(system.acts().is_empty() || system.acts().last() != Some(&done));
        let invocation = invoked.unwrap();
        assert_eq!(
            act_for(&core, act, group, &invocation),
            Ok(json!({ "done": true }))
        );
        assert_eq!(system.acts().last(), Some(&done));
        // An invocation does one act.
        let again = act_for(&core, act, group, &invocation).unwrap_err();
        assert_eq!(again.code, ErrorCode::InvalidParams);
    }

    // Denied: the command never reaches the app, and nothing happens.
    let before = system.acts().len();
    let (_, denied) = held(&core, &deliveries, "deny", || {
        invoke(&core, ERIS, "restart")
    });
    assert_eq!(denied.unwrap_err().code, ErrorCode::PermissionDenied);
    assert!(named(&deliveries, "cmd.invoked").is_empty());
    assert_eq!(system.acts().len(), before);
}

/// Run a turn of `line`, answering every invocation of the System app with its system.act as the
/// app does, and every approval with `answer`; the approvals that were asked.
fn turn(core: &Core, deliveries: &Receiver<Delivery>, line: &str, answer: &str) -> Vec<Value> {
    let params = json!({ "text": line, "scope": { "permission": "brain:converse" } });
    let turn = call(core, "desk", "brain.say", params).unwrap()["turnId"].clone();
    let mut asked = Vec::new();
    std::thread::scope(|threads| {
        loop {
            let delivery = deliveries
                .recv_timeout(Duration::from_secs(10))
                .expect("a delivery within 10 s");
            let event = serde_json::to_value(delivery.event).unwrap();
            let (name, data) = (event["event"].as_str().unwrap_or(""), event["data"].clone());
            match name {
                "cmd.invoked" => {
                    threads.spawn(move || {
                        let invocation = data["invocationId"].as_str().unwrap();
                        let done = act_for(core, "lock", "session", invocation);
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

#[test]
fn a_line_naming_lock_needs_no_card() {
    let echo = Echo::start();
    let home = home("system-agent-lock");
    let system = Arc::new(FakeSystem::new());
    let core = Arc::new(core_with(&home, &system, "", Some(&echo)));
    core.route_tools();
    let deliveries = core.events().subscribe_addressed();

    // The person's own words ask for the lock, in Korean or in English: no card.
    let korean = "tool: 화면 잠가 줘\ntool endue_system_lock as eris: {}";
    assert!(turn(&core, &deliveries, korean, "deny").is_empty());
    assert!(turn(&core, &deliveries, "system lock, please", "deny").is_empty());
    assert_eq!(system.acts(), [Act::Lock, Act::Lock]);

    // A line that names no lock (the tool's name is not a word of it) waits for the person.
    let asked = turn(
        &core,
        &deliveries,
        "tool endue_system_lock as eris: {}",
        "deny",
    );
    assert_eq!(asked.len(), 1);
    assert_eq!(asked[0]["action"], "system.act");
    assert_eq!(asked[0]["target"], "lock");
    assert_eq!(asked[0]["caller"], ERIS);
    assert_eq!(system.acts().len(), 2, "a denied lock does nothing");
    let asked = turn(
        &core,
        &deliveries,
        "tool endue_system_lock as eris: {}",
        "once",
    );
    assert_eq!(asked.len(), 1);
    assert_eq!(system.acts().len(), 3);
}

#[test]
fn an_invocation_id_is_only_the_system_apps() {
    let home = home("system-agent-forged");
    let system = Arc::new(FakeSystem::new());
    let core = core_with(&home, &system, "", None);
    let other = "example.other";
    grant(&core, other, control(&["session"]));
    grant(
        &core,
        "desk",
        json!({ "permission": "cmd:invoke", "ids": ["endue.system.lock"] }),
    );
    let invocation = invoke(&core, "desk", "lock").unwrap();

    // Another app may not name it, and the app may not name a forged id or another act's.
    let forged =
        json!({ "act": "lock", "invocationId": invocation, "scope": control(&["session"]) });
    let refused = call(&core, other, "system.act", forged).unwrap_err();
    assert_eq!(refused.code, ErrorCode::InvalidParams);
    let made_up = act_for(&core, "lock", "session", "i-999").unwrap_err();
    assert_eq!(made_up.code, ErrorCode::InvalidParams);
    let other_act = act_for(&core, "sleep", "power", &invocation).unwrap_err();
    assert_eq!(other_act.code, ErrorCode::InvalidParams);
    assert!(system.acts().is_empty());

    // The person's own command runs at once, once.
    assert_eq!(
        act_for(&core, "lock", "session", &invocation),
        Ok(json!({ "done": true }))
    );
    assert_eq!(system.acts(), [Act::Lock]);
}

#[test]
fn another_agent_is_asked_and_capped() {
    let home = home("system-agent-other");
    let system = Arc::new(FakeSystem::new());
    let init = "agents:\n  mira:\n    allow:\n      - permission: cmd:invoke\n        ids: [endue.system.lock]\n";
    let core = core_with(&home, &system, init, None);
    let deliveries = core.events().subscribe_addressed();

    // Mira's lock reaches the app, and no line of the person's asked for it: it waits.
    let invocation = invoke(&core, MIRA, "lock").unwrap();
    let (approval, done) = held(&core, &deliveries, "deny", || {
        act_for(&core, "lock", "session", &invocation)
    });
    assert_eq!(approval.data()["caller"], MIRA);
    assert_eq!(approval.data()["action"], "system.act");
    assert_eq!(done.unwrap_err().code, ErrorCode::PermissionDenied);
    assert!(system.acts().is_empty());

    // Her allowlist leaves sleep out: it never reaches the app.
    let capped = invoke(&core, MIRA, "sleep").unwrap_err();
    assert_eq!(capped.code, ErrorCode::PermissionDenied);
    assert!(named(&deliveries, "cmd.invoked").is_empty());
}

#[test]
fn a_notice_button_runs_only_the_apps_own_command() {
    let home = home("system-agent-notice");
    let system = Arc::new(FakeSystem::new());
    let core = core_with(&home, &system, "", None);
    let deliveries = core.events().subscribe_addressed();
    let restore = "endue.system.restore";
    call(
        &core,
        SYSTEM,
        "cmd.register",
        json!({ "id": restore, "title": "Restore" }),
    )
    .unwrap();
    grant(&core, SYSTEM, json!({ "permission": "ui:notify" }));
    grant(&core, "example.other", json!({ "permission": "ui:notify" }));
    let notice = json!({ "title": "Eris set the volume to 30", "level": "success",
        "action": { "label": "Undo", "command": restore, "args": { "result": { "before": {} } } },
        "scope": { "permission": "ui:notify" } });

    call(&core, SYSTEM, "ui.notify", notice.clone()).unwrap();
    let shown = wait_for(&deliveries, "ui.notified");
    assert_eq!(shown.data()["action"], notice["action"]);

    // Another app may not put the System app's command on its notice.
    let refused = call(&core, "example.other", "ui.notify", notice).unwrap_err();
    assert_eq!(refused.code, ErrorCode::InvalidParams);
}

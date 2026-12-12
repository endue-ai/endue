//! Acceptance tests of #1325 (ADR 0662): Eris hides an app, empties the Trash and ejects a disk, as
//! a person does from the Dock and the Finder. A hide asks for no card and apps.list reports the
//! app hidden; emptying the Trash waits for the person at every call, through the computer app's
//! irreversible command only; an eject asks nothing. Everything runs on desk-computer's
//! `FakeComputer` and desk-sys's `FakeVolumes`: no real Trash is emptied and no real disk ejected.

mod common;
#[allow(dead_code)]
#[path = "computer/fake.rs"]
mod fake;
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
use desk_sys::volumes::{Call, FakeVolumes};
use serde_json::{Value, json};
use support::*;

const COMPUTER: &str = "endue.computer";
const ERIS: &str = "agent:eris";

/// A core with the built-in Computer app on, holding computer:see and computer:control, on the
/// fake computer and `volumes`; `echo` answers as the brain.
fn core_with(home: &Path, volumes: &Arc<FakeVolumes>, echo: Option<&Echo>) -> Core {
    let file = home.join("init.yaml");
    fs::write(&file, "").unwrap();
    let mut core = Core::new(roots(home))
        .with_prompter(NeverAsk)
        .with_init_file(file)
        .with_computer(fake::fake() as _)
        .with_volumes(Arc::clone(volumes) as _);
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
    let app = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../apps/computer");
    assert!(core.install_app(&app, true).built_in);
    set_enabled(&core, COMPUTER, true);
    grant(&core, COMPUTER, fake::see(None));
    grant(&core, COMPUTER, fake::control(None));
    for name in ["eject", "empty-trash", "volumes", "hide"] {
        let id = format!("{COMPUTER}.{name}");
        let params = json!({ "id": id, "title": name });
        call(&core, COMPUTER, "cmd.register", params).unwrap();
    }
    core
}

fn invoke(core: &Core, caller: &str, name: &str, args: Value) -> Result<String, BridgeError> {
    let id = format!("{COMPUTER}.{name}");
    let params =
        json!({ "id": id, "args": args, "scope": { "permission": "cmd:invoke", "ids": [id] } });
    let started = call(core, caller, "cmd.invoke", params)?;
    Ok(started["invocationId"].as_str().unwrap().to_owned())
}

/// What the Computer app does with an invocation of empty-trash: computer.trash.empty naming it.
fn empty_for(core: &Core, invocation: &str) -> Result<Value, BridgeError> {
    let params = json!({ "invocationId": invocation, "scope": fake::control(None) });
    call(core, COMPUTER, "computer.trash.empty", params)
}

#[test]
fn a_hide_asks_no_card_and_the_list_reports_the_app_hidden() {
    let (home, computer) = (home("computer-hide"), fake::fake());
    let core = fake::core(&home, &computer);
    let deliveries = core.events().subscribe_addressed();
    grant(&core, fake::MIRA, fake::control(None));
    grant(&core, fake::APP, fake::see(None));

    let params = json!({ "pid": 530, "scope": fake::control(None) });
    let done = call(&core, fake::MIRA, "computer.apps.hide", params).unwrap();
    assert_eq!(done["summary"], "hide the app of pid 530 in TextEdit");
    assert!(named(&deliveries, "perm.approval").is_empty(), "no card");
    let listed = call(
        &core,
        fake::APP,
        "computer.apps.list",
        json!({ "scope": fake::see(None) }),
    )
    .unwrap();
    let hidden: Vec<&Value> = listed["apps"]
        .as_array()
        .unwrap()
        .iter()
        .filter(|app| app["hidden"] == true)
        .collect();
    assert_eq!(hidden.len(), 1, "{listed}");
    assert_eq!(hidden[0]["bundleId"], fake::TEXTEDIT);

    // A scope whose apps leave TextEdit out may not hide it.
    let narrow = json!({ "pid": 530, "scope": fake::control(Some(&[fake::SAFARI])) });
    let refused = call(&core, fake::MIRA, "computer.apps.hide", narrow).unwrap_err();
    assert_eq!(refused.code, ErrorCode::PermissionDenied);
}

#[test]
fn emptying_the_trash_asks_once_per_act() {
    let home = home("computer-trash");
    let volumes = Arc::new(FakeVolumes::new().with_trash(4));
    let core = core_with(&home, &volumes, None);
    let deliveries = core.events().subscribe_addressed();

    for level in ["never", "every"] {
        let params = json!({ "key": "eris.approvals", "value": level });
        call(&core, "desk", "settings.set", params).unwrap();
        let (approval, invoked) = held(&core, &deliveries, "once", || {
            invoke(&core, ERIS, "empty-trash", json!({}))
        });
        let data = approval.data();
        assert_eq!(data["action"], "cmd.invoke", "{level}");
        assert_eq!(data["target"], "endue.computer.empty-trash");
        assert!(
            data.get("task").is_none() && data.get("always").is_none(),
            "only once: {data}"
        );
        let invocation = invoked.unwrap();
        assert!(empty_for(&core, &invocation).is_ok());
        // One approval is one emptying.
        let again = empty_for(&core, &invocation).unwrap_err();
        assert_eq!(again.code, ErrorCode::InvalidParams);
    }
    assert_eq!(volumes.calls(), [Call::EmptyTrash, Call::EmptyTrash]);
    assert_eq!(volumes.trash(), 0);

    // Denied: the command never reaches the app.
    let (_, denied) = held(&core, &deliveries, "deny", || {
        invoke(&core, ERIS, "empty-trash", json!({}))
    });
    assert_eq!(denied.unwrap_err().code, ErrorCode::PermissionDenied);
    assert!(named(&deliveries, "cmd.invoked").is_empty());

    // An agent never empties it itself, whatever it holds; nor names another app's invocation.
    grant(&core, ERIS, fake::control(None));
    let own = json!({ "scope": fake::control(None) });
    let refused = call(&core, ERIS, "computer.trash.empty", own).unwrap_err();
    assert_eq!(refused.code, ErrorCode::PermissionDenied);
    grant(&core, fake::APP, fake::control(None));
    let forged = json!({ "invocationId": "i-1", "scope": fake::control(None) });
    let forged = call(&core, fake::APP, "computer.trash.empty", forged).unwrap_err();
    assert_eq!(forged.code, ErrorCode::InvalidParams);
    assert_eq!(volumes.calls().len(), 2);
}

/// Run a turn of `line`, answering every invocation of the Computer app's eject as the app does;
/// the approvals that were asked.
fn turn(core: &Core, deliveries: &Receiver<Delivery>, line: &str) -> Vec<Value> {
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
                        let path = data["args"]["disk"].as_str().unwrap();
                        let params = json!({ "path": path, "invocationId": invocation,
                            "scope": fake::control(None) });
                        let answered = match call(core, COMPUTER, "computer.volumes.eject", params)
                        {
                            Ok(result) => json!({ "invocationId": invocation, "result": result }),
                            Err(e) => json!({ "invocationId": invocation,
                                "error": { "code": "failed", "message": e.message } }),
                        };
                        call(core, COMPUTER, "cmd.answer", answered).unwrap();
                    });
                }
                "perm.approval" => {
                    let params = json!({ "approvalId": data["approvalId"], "answer": "deny",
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
fn an_eject_asks_nothing_for_a_line_that_names_it() {
    let echo = Echo::start();
    let home = home("computer-eject");
    let volumes = Arc::new(
        FakeVolumes::new()
            .with_volume("Installer", "/Volumes/Installer")
            .with_volume("Backup", "/Volumes/Backup")
            .with_busy("/Volumes/Backup"),
    );
    let core = Arc::new(core_with(&home, &volumes, Some(&echo)));
    core.route_tools();
    let deliveries = core.events().subscribe_addressed();

    let line = "eject the Installer disk\n\
        tool endue_computer_eject as eris: {\"disk\": \"/Volumes/Installer\"}";
    assert!(turn(&core, &deliveries, line).is_empty(), "no card");
    let ejected = Call::Eject("/Volumes/Installer".into());
    assert_eq!(volumes.calls(), [ejected.clone()]);
    assert_eq!(volumes.mounted().len(), 1);

    // The system's refusal of a disk in use is the answer, as it said it; nothing is forced.
    let params = json!({ "path": "/Volumes/Backup", "scope": fake::control(None) });
    let refused = call(&core, COMPUTER, "computer.volumes.eject", params).unwrap_err();
    assert!(refused.message.contains("dissented"), "{refused:?}");
    // A path that is no ejectable disk is not_found before the system is asked.
    let params = json!({ "path": "/", "scope": fake::control(None) });
    let startup = call(&core, COMPUTER, "computer.volumes.eject", params).unwrap_err();
    assert_eq!(startup.code, ErrorCode::NotFound);
    assert_eq!(volumes.calls().len(), 2);
    let listed = call(
        &core,
        COMPUTER,
        "computer.volumes.list",
        json!({ "scope": fake::see(None) }),
    )
    .unwrap();
    assert_eq!(
        listed,
        json!({ "volumes": [{ "name": "Backup", "path": "/Volumes/Backup" }] })
    );
}

#[test]
fn without_volumes_every_call_is_unsupported() {
    let (home, computer) = (home("computer-no-volumes"), fake::fake());
    let core = fake::core(&home, &computer);
    grant(&core, fake::APP, fake::see(None));
    grant(&core, fake::APP, fake::control(None));
    let list = json!({ "scope": fake::see(None) });
    let eject = json!({ "path": "/Volumes/Installer", "scope": fake::control(None) });
    let empty = json!({ "scope": fake::control(None) });
    for (method, params) in [
        ("computer.volumes.list", list),
        ("computer.volumes.eject", eject),
        ("computer.trash.empty", empty),
    ] {
        let refused = call(&core, fake::APP, method, params).unwrap_err();
        assert_eq!(refused.code, ErrorCode::Unsupported, "{method}");
    }
}


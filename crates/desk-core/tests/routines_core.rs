//! Routines in the core (ADR 0500): routines.* for the runtime alone, a run of a routine's line as
//! Eris on a scripted brain, the allow list, and nobody approving for a person who is not there.
//! Resuming a paused routine is standing configuration, as adding or changing one is.

#[path = "routines/brain.rs"]
mod brain;
mod common;
#[path = "routines/mod.rs"]
mod fixtures;
mod support;

use std::sync::Arc;
use std::time::Duration;

use brain::*;
use common::Echo;
use desk_bridge::ErrorCode;
use desk_core::Language;
use serde_json::{Value, json};
use support::*;

fn set(core: &desk_core::Core, routine: Value) -> Result<Value, desk_bridge::BridgeError> {
    call(core, "desk", "routines.set", json!({ "routine": routine }))
}

fn routine(id: &str, allow: Value) -> Value {
    json!({ "id": id, "name": "Mail", "when": { "every": 30 },
        "line": "Send the weekly summary.", "allow": allow,
        "output": "notice", "missed": "skip", "enabled": true })
}

#[test]
fn the_runtime_alone_manages_routines() {
    let echo = Echo::start();
    let home = home("routines-manage");
    let (core, _deliveries) = core_on(scripted(&echo, "example_mail_latest", json!({})), &home);
    set(&core, routine("weekly", json!(["example.mail.*"]))).unwrap();
    let listed = call(&core, "desk", "routines.list", json!({})).unwrap();
    assert_eq!(listed["routines"][0]["routine"]["id"], "weekly");
    assert!(listed["routines"][0]["nextAt"].is_string());
    for method in ["routines.list", "routines.runs"] {
        let refused = call(&core, MAIL, method, json!({})).unwrap_err();
        assert_eq!(refused.code, ErrorCode::PermissionDenied, "{method}");
    }
    let refused = set(&core, routine("x", json!([]))).map(|_| ());
    assert!(refused.is_ok(), "the runtime may add one");
    let as_app = call(
        &core,
        MAIL,
        "routines.set",
        json!({ "routine": routine("y", json!([])) }),
    );
    assert_eq!(as_app.unwrap_err().code, ErrorCode::PermissionDenied);
    let mut bad = routine("bad", json!([]));
    bad["when"] = json!({ "at": ["09:00"], "zone": "Nowhere/Here" });
    assert_eq!(set(&core, bad).unwrap_err().code, ErrorCode::InvalidParams);
    let mut blank = routine("blank", json!([]));
    blank["line"] = json!("  ");
    assert_eq!(
        set(&core, blank).unwrap_err().code,
        ErrorCode::InvalidParams
    );
    call(&core, "desk", "routines.remove", json!({ "id": "x" })).unwrap();
    let listed = call(&core, "desk", "routines.list", json!({})).unwrap();
    assert_eq!(listed["routines"].as_array().unwrap().len(), 1);
    assert_eq!(
        call(&core, "desk", "routines.runs", json!({})).unwrap()["runs"],
        json!([])
    );
}

#[test]
fn an_unattended_run_holds_what_cannot_be_taken_back() {
    let echo = Echo::start();
    let home = home("routines-held");
    let brain = scripted(&echo, "example_mail_send", json!({ "to": "team" }));
    let (core, deliveries) = core_on(brain.clone(), &home);
    grant(&core, "desk", manage());
    set(&core, routine("weekly", json!(["example.mail.*"]))).unwrap();
    call(&core, "desk", "routines.run", json!({ "id": "weekly" })).unwrap();
    let (run, approvals) = until_ended(&core, &deliveries);
    assert!(
        approvals.is_empty(),
        "no card for an empty chair: {approvals:?}"
    );
    assert_eq!(run["state"], "done");
    assert_eq!(run["waits"].as_array().unwrap().len(), 1);
    // The brain heard the line, and that the call waits for the person.
    let asked = brain.asked.lock().unwrap()[0].message.content[0]
        .text
        .clone();
    assert!(asked.contains("Send the weekly summary."), "{asked}");
    assert!(run["answer"].as_str().unwrap().contains("held"), "{run}");
    let listed = call(&core, "desk", "routines.list", json!({})).unwrap();
    let held = listed["held"][0].clone();
    assert_eq!(held["command"], "example.mail.send");
    assert_eq!(held["args"], json!({ "to": "team" }));
    // The person comes back and approves: it runs then, as Eris, without a card.
    let answering = {
        let core = Arc::clone(&core);
        let id = held["heldId"].clone();
        std::thread::spawn(move || {
            call(
                &core,
                "desk",
                "routines.answer",
                json!({ "heldId": id, "answer": "approve" }),
            )
        })
    };
    let invoked = wait_for(&deliveries, "cmd.invoked");
    assert_eq!(invoked.data()["id"], "example.mail.send");
    assert_eq!(invoked.data()["caller"], "agent:eris");
    let answered =
        json!({ "invocationId": invoked.data()["invocationId"], "result": { "sent": true } });
    call(&core, MAIL, "cmd.answer", answered).unwrap();
    let after = answering.join().unwrap().unwrap();
    assert_eq!(after["held"]["state"], "approved");
    assert_eq!(after["held"]["ok"], true);
}

#[test]
fn a_held_call_waits_under_its_name_in_the_desks_language() {
    let echo = Echo::start();
    for (language, name) in [(Language::En, "Send mail"), (Language::Ko, "메일 보내기")] {
        let brain = scripted(&echo, "example_mail_send", json!({ "to": "team" }));
        let (core, deliveries) = core_on(brain, &home("routines-held-name"));
        core.set_system_language(language);
        set(&core, routine("weekly", json!(["example.mail.*"]))).unwrap();
        call(&core, "desk", "routines.run", json!({ "id": "weekly" })).unwrap();
        until_ended(&core, &deliveries);
        let listed = call(&core, "desk", "routines.list", json!({})).unwrap();
        assert_eq!(listed["held"][0]["title"], name, "{listed}");
    }
}

#[test]
fn a_routine_calls_only_its_own_list() {
    let echo = Echo::start();
    let home = home("routines-allow");
    let brain = scripted(&echo, "example_mail_wipe", json!({}));
    let (core, deliveries) = core_on(brain, &home);
    set(&core, routine("weekly", json!(["example.mail.latest"]))).unwrap();
    call(&core, "desk", "routines.run", json!({ "id": "weekly" })).unwrap();
    let (run, _) = until_ended(&core, &deliveries);
    assert_eq!(run["waits"], json!([]), "refused, not held");
    assert_eq!(run["did"], json!([]));
    assert!(run["answer"].as_str().unwrap().contains("not on"), "{run}");
}

#[test]
fn with_the_person_there_the_card_shows() {
    let echo = Echo::start();
    let home = home("routines-there");
    let brain = scripted(&echo, "example_mail_send", json!({ "to": "team" }));
    let (core, deliveries) = core_on(brain, &home);
    grant(&core, "desk", manage());
    call(
        &core,
        "desk",
        "routines.presence",
        json!({ "present": true }),
    )
    .unwrap();
    set(&core, routine("weekly", json!(["example.mail.*"]))).unwrap();
    call(&core, "desk", "routines.run", json!({ "id": "weekly" })).unwrap();
    let approval = wait_for(&deliveries, "perm.approval");
    assert_eq!(approval.data()["caller"], "agent:eris");
    approve_as_desk(&core, &approval, "once");
    let (run, _) = until_ended(&core, &deliveries);
    assert_eq!(run["waits"], json!([]));
    assert_eq!(run["did"], json!(["example.mail.send"]));
}

#[test]
fn a_due_routine_starts_on_the_tick() {
    let echo = Echo::start();
    let home = home("routines-tick");
    let (core, deliveries) = core_on(scripted(&echo, "example_mail_latest", json!({})), &home);
    set(&core, routine("weekly", json!(["example.mail.*"]))).unwrap();
    assert!(core.tick_routines().is_empty(), "not yet");
    // The next time, as routines.list says it, is in the past for a core whose clock moved on.
    let listed = call(&core, "desk", "routines.list", json!({})).unwrap();
    assert!(listed["routines"][0]["nextAt"].is_string());
    std::thread::sleep(Duration::from_millis(10));
    let late = core.tick_routines_at(std::time::SystemTime::now() + Duration::from_secs(31 * 60));
    assert_eq!(late, ["weekly"]);
    let (run, _) = until_ended(&core, &deliveries);
    assert_eq!(run["start"], "time");
    assert_eq!(run["did"], json!(["example.mail.latest"]));
}

#[test]
fn an_agent_resuming_a_routine_waits_for_the_person() {
    let echo = Echo::start();
    let home = home("routines-resume");
    let (core, deliveries) = core_on(scripted(&echo, "example_mail_latest", json!({})), &home);
    grant(&core, "desk", manage());
    // desk.routines.pause as the runtime registers it: irreversible, its risk local.
    let registered = json!({ "id": "desk.routines.pause", "title": "Pause a routine",
        "agent": true, "description": "Pause a routine, or let it run again.",
        "irreversible": true, "risk": "local" });
    call(&core, "desk", "cmd.register", registered).unwrap();
    let pause = |caller: &str, paused: bool| {
        let params = json!({ "id": "desk.routines.pause",
            "args": { "id": "weekly", "paused": paused },
            "scope": { "permission": "cmd:invoke", "ids": ["desk.routines.pause"] } });
        call(&core, caller, "cmd.invoke", params)
    };
    // Pausing is local: Eris's level lets it run without a question.
    assert!(pause("agent:eris", true).unwrap()["invocationId"].is_string());
    assert!(named(&deliveries, "perm.approval").is_empty());
    // Letting it run again waits for the person, whatever Eris's level lets through.
    let (approval, resumed) = held(&core, &deliveries, "once", || pause("agent:eris", false));
    assert_eq!(approval.data()["target"], "desk.routines.pause");
    assert!(resumed.unwrap()["invocationId"].is_string());
    // The person resuming it is their own act: no question.
    grant(
        &core,
        "desk",
        json!({ "permission": "cmd:invoke", "ids": ["desk.routines.pause"] }),
    );
    assert!(pause("desk", false).unwrap()["invocationId"].is_string());
    assert!(named(&deliveries, "perm.approval").is_empty());
}

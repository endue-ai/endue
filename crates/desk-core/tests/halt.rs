//! Acceptance tests of #1280 (JV-10, ADR 0620): brain.halt stops everything that acts for the
//! person (her turn, routine runs, local agent runs she started, the computer), holds routine
//! starts until the person resumes, and tells the runtime; a spoken "stop everything" halts with
//! no brain at all.

mod common;
mod eris_brain;
// The fixture the computer.* tests share; this file uses part of it.
#[allow(dead_code)]
#[path = "computer/fake.rs"]
mod fake;
mod support;

use std::sync::mpsc::Receiver;
use std::time::{Duration, SystemTime};

use common::Echo;
use desk_bridge::ErrorCode;
use desk_core::{Core, Delivery};
use eris_brain::*;
use serde_json::{Value, json};
use support::*;

fn halt(core: &Core, params: Value) -> Result<Value, desk_bridge::BridgeError> {
    call(core, "desk", "brain.halt", params)
}

fn set(core: &Core, id: &str, missed: &str) {
    let routine = json!({ "id": id, "name": format!("Routine {id}"), "when": { "every": 5 },
        "line": "Check my latest mail.", "allow": ["example.mail.*"],
        "output": "notice", "missed": missed, "enabled": true });
    call(core, "desk", "routines.set", json!({ "routine": routine })).unwrap();
}

/// Skip deliveries until `n` calls of the mail app's command wait for their answers.
fn invoked(deliveries: &Receiver<Delivery>, n: usize) {
    for _ in 0..n {
        wait_for(deliveries, "cmd.invoked");
    }
}

fn runs(core: &Core) -> Vec<Value> {
    let params = json!({ "agent": "codex", "scope": { "permission": "agents:manage" } });
    let runs = call(core, "desk", "agents.runs", params).unwrap()["runs"].clone();
    runs.as_array().unwrap().clone()
}

fn state_of(core: &Core, run: &Value) -> String {
    let ours = runs(core).into_iter().find(|r| r["runId"] == *run).unwrap();
    ours["state"].as_str().unwrap().to_owned()
}

#[cfg(unix)]
fn codex(home: &std::path::Path) -> std::path::PathBuf {
    use std::fs;
    use std::os::unix::fs::PermissionsExt;
    let bin = home.join("bin");
    fs::create_dir_all(&bin).unwrap();
    let codex = bin.join("codex");
    fs::write(&codex, "#!/bin/sh\nexec /bin/sleep 30\n").unwrap();
    fs::set_permissions(&codex, fs::Permissions::from_mode(0o755)).unwrap();
    bin
}

fn ask_codex(core: &Core, prompt: &str) -> Value {
    let ask = json!({ "agent": "codex", "prompt": prompt,
        "scope": { "permission": "agents:manage" } });
    call(core, "desk", "agents.ask", ask).unwrap()["run"]["runId"].clone()
}

#[test]
fn only_the_desk_halts() {
    let echo = Echo::start();
    let home = home("halt-callers");
    let (core, _deliveries) = core_on(errands(&echo, 1), &home);
    for caller in [MAIL, "agent:eris", "cli"] {
        let refused = call(&core, caller, "brain.halt", json!({})).unwrap_err();
        assert_eq!(refused.code, ErrorCode::PermissionDenied, "{caller}");
        let resume = json!({ "resume": true });
        let refused = call(&core, caller, "brain.halt", resume).unwrap_err();
        assert_eq!(refused.code, ErrorCode::PermissionDenied, "{caller}");
    }
    assert!(!core.halted());
}

#[test]
fn halt_and_resume_are_told_to_the_runtime() {
    let echo = Echo::start();
    let home = home("halt-told");
    let (core, deliveries) = core_on(errands(&echo, 1), &home);
    drain(&deliveries);
    let first = halt(&core, json!({})).unwrap();
    assert_eq!(first["halted"], true);
    let told = named(&deliveries, "brain.halted");
    assert_eq!(told.len(), 1);
    assert_eq!(*told[0].data(), first, "the event carries what stopped");
    // A second halt finds nothing new to stop.
    let again = halt(&core, json!({})).unwrap();
    let nothing = json!({ "turns": 0, "routines": [], "agents": [], "computer": false });
    assert_eq!(again["stopped"], nothing);
    assert_eq!(
        named(&deliveries, "brain.halted")[0].data()["stopped"],
        nothing
    );
    halt(&core, json!({ "resume": true })).unwrap();
    let told = named(&deliveries, "brain.halted");
    assert_eq!(told.len(), 1);
    assert_eq!(*told[0].data(), json!({ "halted": false }));
    halt(&core, json!({ "resume": true })).unwrap();
    assert!(
        named(&deliveries, "brain.halted").is_empty(),
        "resuming again tells nothing"
    );
}

#[cfg(unix)]
#[test]
fn halt_stops_her_turn_routines_her_agents_and_the_computer() {
    let echo = Echo::start();
    let home = home("halt-all");
    let bin = codex(&home);
    let (core, deliveries) = core_with(errands(&echo, usize::MAX), &home, Some(bin));
    // The person's own run, started before anything of hers: it stays.
    let theirs = ask_codex(&core, "Tidy the notes");
    set(&core, "mail", "skip");
    call(&core, "desk", "routines.run", json!({ "id": "mail" })).unwrap();
    invoked(&deliveries, 1);
    let turn = say(&core, "Check my latest mail");
    invoked(&deliveries, 1);
    // Her turn's command starts a local run, as desk.agents.ask does: it is hers.
    let hers = ask_codex(&core, "Rename the loader");
    std::thread::sleep(Duration::from_millis(300));
    drain(&deliveries);

    let halted = halt(&core, json!({})).unwrap();
    assert_eq!(halted["halted"], true);
    let stopped = &halted["stopped"];
    assert_eq!(stopped["turns"], 1, "{stopped}");
    assert_eq!(stopped["routines"], json!(["Routine mail"]));
    assert_eq!(stopped["agents"], json!(["Codex"]));
    assert_eq!(stopped["computer"], true);
    assert!(core.computer_stopped());
    assert!(core.halted());

    let seen = drain(&deliveries);
    let ended = seen.iter().find(|d| {
        d.name() == "brain.turn"
            && d.data()["turnId"] == turn.as_str()
            && d.data()["kind"] == "error"
    });
    assert_eq!(ended.expect("her turn ended").data()["reason"], "stopped");
    let told: Vec<&Seen> = seen.iter().filter(|d| d.name() == "brain.halted").collect();
    assert_eq!(told.len(), 1);
    assert!(told[0].is_for("desk") && !told[0].is_for(MAIL));
    assert_eq!(told[0].data()["stopped"], *stopped);
    assert_eq!(state_of(&core, &hers), "stopped");
    assert_eq!(state_of(&core, &theirs), "running");
    let ended = |d: &Seen| d.name() == "routines.changed" && d.data()["run"]["state"] != "running";
    let run = match seen
        .iter()
        .find(|d| d.data()["run"].is_object() && ended(d))
    {
        Some(run) => run.clone(),
        None => wait_for(&deliveries, "routines.changed"),
    };
    assert_eq!(run.data()["run"]["state"], "stopped", "{:?}", run.event);

    // Halting again stops nothing new.
    let again = halt(&core, json!({})).unwrap();
    assert_eq!(
        again["stopped"],
        json!({ "turns": 0, "routines": [], "agents": [], "computer": false })
    );
    let params = json!({ "runId": theirs, "scope": { "permission": "agents:manage" } });
    call(&core, "desk", "agents.stop", params).unwrap();
}

#[test]
fn halt_holds_routine_starts_until_resume() {
    let echo = Echo::start();
    let home = home("halt-routines");
    let (core, deliveries) = core_on(errands(&echo, usize::MAX), &home);
    set(&core, "once", "once");
    set(&core, "skip", "skip");
    halt(&core, json!({})).unwrap();
    let now = SystemTime::now();
    assert_eq!(
        core.tick_routines_at(now + Duration::from_secs(10 * 60)),
        Vec::<String>::new()
    );
    let refused = call(&core, "desk", "routines.run", json!({ "id": "once" })).unwrap_err();
    assert_eq!(refused.code, ErrorCode::InvalidParams);
    assert!(refused.message.contains("resume"), "{}", refused.message);

    drain(&deliveries);
    let resumed = halt(&core, json!({ "resume": true })).unwrap();
    assert_eq!(resumed, json!({ "halted": false }));
    assert!(!core.halted());
    assert!(!core.computer_stopped());
    let told = named(&deliveries, "brain.halted");
    assert_eq!(told.len(), 1);
    assert_eq!(*told[0].data(), json!({ "halted": false }));
    // The time that passed meanwhile follows each routine's missed.
    let started = core.tick_routines_at(now + Duration::from_secs(20 * 60));
    assert_eq!(started, vec!["once".to_owned()]);
    let listed = call(&core, "desk", "routines.runs", json!({ "id": "once" })).unwrap();
    assert_eq!(listed["runs"][0]["start"], "missed");
    // Resuming again tells nothing.
    halt(&core, json!({ "resume": true })).unwrap();
    assert!(named(&deliveries, "brain.halted").is_empty());
}

#[test]
fn spoken_stop_everything_halts_without_a_brain() {
    let (home, fake) = (home("halt-voice"), fake::fake());
    let core = fake::core(&home, &fake);
    let deliveries = core.events().subscribe_addressed();
    let hear = |text: &str| {
        let params = json!({ "text": text, "final": true, "lang": "ko" });
        call(&core, "desk", "voice.hear", params).unwrap()
    };
    let heard = hear("전부 멈춰");
    assert_eq!(heard["mark"], "done", "{heard}");
    assert_eq!(heard["ends"], true, "the conversation ends: {heard}");
    assert!(core.halted());
    assert!(core.computer_stopped());
    let told = named(&deliveries, "brain.halted");
    assert_eq!(told.len(), 1);
    assert_eq!(told[0].data()["halted"], true);

    assert_eq!(hear("재개해")["mark"], "done");
    assert!(!core.halted());
    assert!(!core.computer_stopped());
    let told = named(&deliveries, "brain.halted");
    assert_eq!(*told[0].data(), json!({ "halted": false }));
}

#[test]
fn spoken_go_on_resumes_only_while_halted() {
    let (home, fake) = (home("halt-go-on"), fake::fake());
    let core = fake::core(&home, &fake);
    let deliveries = core.events().subscribe_addressed();
    let hear = |text: &str| {
        let params = json!({ "text": text, "final": true, "lang": "ko" });
        call(&core, "desk", "voice.hear", params).unwrap()
    };
    // Not halted: "계속해" goes on with her answer, and resumes nothing (JV-02c).
    let heard = hear("계속해");
    assert_eq!(heard["heard"], "eris", "{heard}");
    assert_eq!(heard["text"], "계속해", "{heard}");
    assert!(named(&deliveries, "brain.halted").is_empty());
    // Halted another way (the desk's stop-all), the same words resume it all.
    halt(&core, json!({})).unwrap();
    assert!(core.halted());
    let heard = hear("계속해");
    assert_eq!(heard["mark"], "done", "{heard}");
    assert!(!core.halted());
    let told = named(&deliveries, "brain.halted");
    assert_eq!(
        *told.last().expect("told").data(),
        json!({ "halted": false })
    );
}

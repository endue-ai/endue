//! Acceptance tests of #1497 (ADR 0765): the desk's own scripts for macOS apps as commands, on
//! desk-sys's `FakeScripting`, never this computer's apps. Safari's tabs is the first: registered
//! only where apps can be scripted, read only, run by Eris with no scope prompt. macOS's answer is
//! read before a run: never asked, she is told to say why and call again with `allow: true`, which
//! asks; denied or closed, the answer says so in words and nothing runs. "Stop everything" ends a
//! run, and none starts while halted.

mod layer;

use std::sync::Arc;
use std::thread;
use std::time::{Duration, Instant};

use desk_bridge::ErrorCode;
use desk_core::RefuseAll;
use desk_sys::scripting::fake::FakeScripting;
use desk_sys::scripting::{App, Consent, SAFARI_TABS};
use layer::Desk;
use serde_json::{Value, json};

const ERIS: &str = "agent:eris";
const TABS: &str = "desk.safari.tabs";

fn two_tabs() -> Value {
    json!({ "tabs": [
        { "window": 1, "tab": 1, "title": "Mail", "url": "https://mail.example",
          "current": false, "front": false },
        { "window": 1, "tab": 2, "title": "Docs", "url": "https://docs.example",
          "current": true, "front": true }
    ], "more": 0 })
}

/// A desk whose apps are `fake`, and whose person refuses every scope prompt.
fn desk(tag: &str, fake: FakeScripting) -> (Desk, Arc<FakeScripting>) {
    let fake = Arc::new(fake);
    let shared = fake.clone();
    let desk = Desk::built(tag, move |core, _| {
        core.with_scripting(shared).with_prompter(RefuseAll)
    });
    (desk, fake)
}

/// cmd.invoke as `caller` with `args`: the invocation's id.
fn invoke(desk: &Desk, caller: &str, args: Value) -> String {
    let scope = json!({ "permission": "cmd:invoke", "ids": [TABS] });
    let params = json!({ "id": TABS, "args": args, "scope": scope });
    let started = desk.ok(caller, "cmd.invoke", params);
    started["invocationId"].as_str().unwrap().to_owned()
}

/// The answer to `invocation`. No card may come first.
fn answered(desk: &Desk, invocation: &str) -> Value {
    loop {
        let delivery = desk.seen.recv_timeout(Duration::from_secs(10));
        let event = serde_json::to_value(delivery.expect("no cmd.answered within 10 s").event);
        let event = event.unwrap();
        assert_ne!(event["event"], "perm.approval", "a read waits for no card");
        if event["event"] == "cmd.answered" && event["data"]["invocationId"] == invocation {
            return event["data"].clone();
        }
    }
}

fn tabs(desk: &Desk, args: Value) -> Value {
    let invocation = invoke(desk, ERIS, args);
    answered(desk, &invocation)
}

fn failure(answer: &Value) -> String {
    assert_eq!(answer["ok"], false, "{answer}");
    answer["error"]["message"].as_str().unwrap().to_owned()
}

#[test]
fn safaris_tabs_are_a_read_only_tool_where_apps_can_be_scripted() {
    let (desk, _) = desk("scripting-tool", FakeScripting::new());
    let listed = desk.ok(ERIS, "cmd.tools", json!({}));
    let listed = listed["tools"].as_array().unwrap();
    let tool = listed.iter().find(|t| t["command"] == TABS);
    let tool = tool.expect("Safari's tabs are among Eris's tools");
    assert_eq!(tool["readOnly"], true, "{tool}");
    // Without scripts (off macOS), there is no such tool.
    let plain = Desk::built("scripting-none", |core, _| core);
    let listed = plain.ok(ERIS, "cmd.tools", json!({}));
    let listed = listed["tools"].as_array().unwrap();
    assert!(listed.iter().all(|t| t["command"] != TABS));
}

#[test]
fn a_granted_app_answers_with_where_it_came_from() {
    let fake = FakeScripting::new().answering(&SAFARI_TABS, two_tabs());
    let (desk, fake) = desk("scripting-granted", fake);
    let answer = tabs(&desk, json!({ "limit": 5 }));
    assert_eq!(answer["ok"], true, "{answer}");
    let result = &answer["result"];
    assert_eq!(result["tabs"][1]["title"], "Docs");
    assert_eq!(result["from"], "safari");
    let runs = fake.runs();
    assert_eq!(runs.len(), 1);
    assert_eq!(runs[0].script, "safari.tabs");
    assert_eq!(
        runs[0].params,
        json!({ "limit": 5 }),
        "allow never reaches the script"
    );
    assert_eq!(
        fake.asked(),
        0,
        "macOS is not asked when it already answered"
    );
}

#[test]
fn never_asked_she_says_why_then_allow_asks_macos() {
    let fake = FakeScripting::new()
        .with_consent(App::Safari, Consent::NotAsked)
        .answering(&SAFARI_TABS, two_tabs());
    let (desk, fake) = desk("scripting-not-asked", fake);
    let why = failure(&tabs(&desk, json!({})));
    assert!(why.contains("has not yet asked"), "{why}");
    assert!(why.contains("allow: true"), "{why}");
    assert!(why.contains("Safari"), "{why}");
    assert_eq!(fake.asked(), 0, "nothing asks macOS before she says why");
    assert!(fake.runs().is_empty());

    let answer = tabs(&desk, json!({ "allow": true }));
    assert_eq!(answer["ok"], true, "{answer}");
    assert_eq!(fake.asked(), 1);
    assert_eq!(fake.runs()[0].params, json!({}));
    // Asked once: the next call runs without asking.
    assert_eq!(tabs(&desk, json!({ "allow": true }))["ok"], true);
    assert_eq!(fake.asked(), 1);
}

#[test]
fn a_refusal_or_a_closed_app_is_said_in_words_and_runs_nothing() {
    let fake = FakeScripting::new()
        .with_consent(App::Safari, Consent::NotAsked)
        .answering_ask(App::Safari, Consent::Denied);
    let (desk, fake) = desk("scripting-denied", fake);
    let why = failure(&tabs(&desk, json!({ "allow": true })));
    assert!(why.contains("System Settings"), "{why}");
    assert!(why.contains("Automation"), "{why}");
    assert_eq!(fake.asked(), 1);
    // Denied: allow asks nothing more.
    let again = failure(&tabs(&desk, json!({ "allow": true })));
    assert!(again.contains("Privacy & Security"), "{again}");
    assert_eq!(fake.asked(), 1);

    fake.set_consent(App::Safari, Consent::NotRunning);
    let closed = failure(&tabs(&desk, json!({})));
    assert!(closed.contains("Safari is not open"), "{closed}");
    assert!(fake.runs().is_empty(), "nothing ran");
}

#[test]
fn system_access_reads_automation_from_the_apps() {
    let fake = FakeScripting::new()
        .with_consent(App::Mail, Consent::NotRunning)
        .with_consent(App::Notes, Consent::NotRunning)
        .with_consent(App::Safari, Consent::NotRunning);
    let (desk, fake) = desk("scripting-access", fake);
    let automation = |desk: &Desk| {
        let read = desk.ok("desk", "system.access", json!({}));
        let needs = read["needs"].as_array().unwrap().clone();
        let automation = needs.iter().find(|n| n["need"] == "automation").cloned();
        automation.unwrap()["state"].clone()
    };
    if !cfg!(target_os = "macos") {
        assert_eq!(automation(&desk), "unsupported");
        return;
    }
    assert_eq!(
        automation(&desk),
        "unknown",
        "macOS tells nothing of closed apps"
    );
    fake.set_consent(App::Notes, Consent::NotAsked);
    assert_eq!(automation(&desk), "notAsked");
    fake.set_consent(App::Safari, Consent::Denied);
    assert_eq!(automation(&desk), "denied");
    fake.set_consent(App::Mail, Consent::Granted);
    assert_eq!(automation(&desk), "granted");
}

#[test]
fn stop_everything_ends_a_run_and_holds_the_next() {
    let fake = FakeScripting::new().holds(&SAFARI_TABS);
    let (desk, fake) = desk("scripting-halt", fake);
    let invocation = invoke(&desk, ERIS, json!({}));
    let start = Instant::now();
    while fake.running() == 0 {
        assert!(
            start.elapsed() < Duration::from_secs(10),
            "the run never started"
        );
        thread::sleep(Duration::from_millis(5));
    }
    let halted = desk.ok("desk", "brain.halt", json!({}));
    assert_eq!(halted["halted"], true);
    let why = failure(&answered(&desk, &invocation));
    assert!(why.contains("everything was stopped"), "{why}");
    // Halted: refused, and nothing runs.
    let held = failure(&tabs(&desk, json!({})));
    assert!(held.contains("resume first"), "{held}");
    assert_eq!(fake.runs().len(), 1);
    desk.ok("desk", "brain.halt", json!({ "resume": true }));
}

#[test]
fn another_agent_needs_its_scope() {
    let (desk, fake) = desk("scripting-scope", FakeScripting::new());
    let scope = json!({ "permission": "cmd:invoke", "ids": [TABS] });
    let params = json!({ "id": TABS, "args": {}, "scope": scope });
    desk.fails(
        "agent:helper",
        "cmd.invoke",
        params,
        ErrorCode::PermissionDenied,
    );
    assert!(fake.runs().is_empty());
}

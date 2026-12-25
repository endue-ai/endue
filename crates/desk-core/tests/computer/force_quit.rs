//! A forced quit and what the apps use (ADR 0931). An agent's forced quit ends the app only after the
//! person's yes to a card that says what is lost, asked every time whatever was allowed before; an
//! app forces none but the computer app for its own command; and the desk, an app a Mac keeps
//! running and one with no Dock icon are refused before anyone is asked.

use std::path::Path;
use std::sync::Arc;

use desk_bridge::{BridgeError, ErrorCode};
use desk_computer::Computer;
use desk_computer::apps::AppOp;
use desk_computer::fake::{Call, FakeComputer};
use desk_core::{Core, Language};
use serde_json::{Value, json};

use super::fake::*;
use super::plan::{desk_with, play, tool};
use super::support::*;

const PAGE: &str = "endue.computer";
const HELPER: i32 = 700;

/// Safari, TextEdit, the Finder, an agent with no Dock icon and the desk itself.
fn running() -> Arc<FakeComputer> {
    let own = i32::try_from(std::process::id()).unwrap();
    let mut helper = app(HELPER, "Helper", "com.example.helper", false);
    helper.regular = false;
    Arc::new(fake_computer().with_apps(vec![
        app(412, "Safari", SAFARI, true),
        app(530, "TextEdit", TEXTEDIT, false),
        app(300, "Finder", "com.apple.finder", false),
        helper,
        app(own, "endue", "ai.endue.desktop", false),
    ]))
}

fn runs(fake: &FakeComputer, pid: i32) -> bool {
    fake.apps().unwrap().iter().any(|app| app.pid == pid)
}

fn force(pid: i32) -> Value {
    json!({ "pid": pid, "force": true, "scope": control(None) })
}

/// A core with the built-in computer app on, and `caller`'s run of one of its commands.
fn with_page(tag: &str, fake: &Arc<FakeComputer>) -> Core {
    let core = core(&home(tag), fake);
    let app = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../apps/computer");
    grant(&core, "desk", json!({ "permission": "app:manage" }));
    assert!(core.install_app(&app, true).built_in);
    set_enabled(&core, PAGE, true);
    grant(&core, PAGE, control(None));
    for name in ["quit", "force-quit"] {
        let params = json!({ "id": format!("{PAGE}.{name}"), "title": name });
        call(&core, PAGE, "cmd.register", params).unwrap();
    }
    core
}

fn invoke(core: &Core, caller: &str, name: &str) -> String {
    let ids = json!({ "permission": "cmd:invoke", "ids": [format!("{PAGE}.{name}")] });
    grant(core, caller, ids.clone());
    let params = json!({
        "id": format!("{PAGE}.{name}"),
        "args": { "app": "TextEdit" },
        "scope": ids,
    });
    let run = call(core, caller, "cmd.invoke", params).unwrap();
    run["invocationId"].as_str().unwrap().to_owned()
}

fn force_for(core: &Core, invocation: &str) -> Result<Value, BridgeError> {
    let mut params = force(530);
    params["invocationId"] = json!(invocation);
    call(core, PAGE, "computer.apps.quit", params)
}

#[test]
fn a_forced_quit_asks_every_time_and_says_what_is_lost() {
    let fake = running();
    let (_echo, core, deliveries) = desk_with(&fake, "force-quit");
    core.set_system_language(Language::Ko);
    let level = json!({ "key": "eris.approvals", "value": "never" });
    call(&core, "desk", "settings.set", level).unwrap();
    // Allowing the app until the stop covers what is typed into it, never its end.
    let lines = [
        tool("input.keys", json!({ "keys": ["cmd+l"] })),
        tool("apps.quit", json!({ "pid": 412, "force": true })),
        tool("apps.quit", json!({ "pid": 530, "force": true })),
    ];
    let played = play(&core, &deliveries, &lines, |card| {
        match card["action"].as_str() {
            Some("computer.apps.quit") if card["target"].to_string().contains("Safari") => "deny",
            Some("computer.apps.quit") => "once",
            _ => "app",
        }
    });
    let quits: Vec<&Value> = played
        .cards
        .iter()
        .filter(|card| card["action"] == "computer.apps.quit")
        .collect();
    assert_eq!(quits.len(), 2, "one for each: {:?}", played.cards);
    for card in &quits {
        assert_eq!(card["risk"], "delete", "{card}");
        assert!(card["task"].is_null() && card["untilStopApp"].is_null());
        assert!(card["always"].is_null(), "{card}");
        let said = card["preview"]["text"].as_str().unwrap();
        assert!(said.contains("강제 종료하기"), "{said}");
        assert!(said.contains("저장하지 않은 내용은 사라짐"), "{said}");
    }
    let oks: Vec<&Value> = played.results.iter().map(|r| &r["ok"]).collect();
    assert_eq!(oks, [true, false, true], "{:?}", played.results);
    assert!(runs(&fake, 412) && !runs(&fake, 530));
    let acts = fake.acts();
    assert!(acts.contains(&Call::App(530, AppOp::ForceQuit)), "{acts:?}");
    assert!(!acts.iter().any(|act| matches!(act, Call::App(412, _))));
}

#[test]
fn the_desk_the_finder_and_an_app_with_no_dock_icon_are_refused_with_no_card() {
    let fake = running();
    let (_echo, core, deliveries) = desk_with(&fake, "force-quit-kept");
    let own = std::process::id();
    let lines = [json!(300), json!(HELPER), json!(own), json!(9_999)]
        .map(|pid| tool("apps.quit", json!({ "pid": pid, "force": true })));
    let played = play(&core, &deliveries, &lines, |_| "once");
    assert!(played.cards.is_empty(), "{:?}", played.cards);
    let said = |n: usize| played.results[n]["message"].as_str().unwrap_or_default();
    assert!(played.results.iter().all(|r| r["ok"] == false));
    assert!(
        said(0).contains("Finder can't be force quit"),
        "{}",
        said(0)
    );
    assert!(
        said(1).contains("Helper can't be force quit"),
        "{}",
        said(1)
    );
    assert!(
        said(2).contains("does not force quit itself"),
        "{}",
        said(2)
    );
    assert!(said(3).contains("no app runs with pid 9999"), "{}", said(3));
    assert!(fake.acts().is_empty(), "{:?}", fake.acts());
}

#[test]
fn an_app_forces_no_quit_but_the_computer_app_for_its_own_command() {
    let fake = running();
    let core = with_page("force-quit-apps", &fake);
    grant(&core, APP, control(None));
    let refused = |answer: Result<Value, BridgeError>| {
        let why = answer.unwrap_err();
        assert_eq!(why.code, ErrorCode::PermissionDenied, "{}", why.message);
        assert!(fake.acts().is_empty(), "{:?}", fake.acts());
    };
    refused(call(&core, APP, "computer.apps.quit", force(530)));
    refused(call(&core, PAGE, "computer.apps.quit", force(530)));
    refused(force_for(&core, "i-404"));
    refused(force_for(&core, &invoke(&core, "desk", "quit")));
    // Another app, an MCP server or a routine that runs the command is not the person.
    for other in [APP, "mcp:files", "routine:nightly"] {
        refused(force_for(&core, &invoke(&core, other, "force-quit")));
    }
    // The person's own run is their word: no card, and good for that run alone.
    let invocation = invoke(&core, "desk", "force-quit");
    force_for(&core, &invocation).unwrap();
    assert_eq!(fake.acts(), [Call::App(530, AppOp::ForceQuit)]);
    let done = json!({ "invocationId": invocation, "result": {} });
    call(&core, PAGE, "cmd.answer", done).unwrap();
    let again = force_for(&core, &invocation).unwrap_err();
    assert_eq!(again.code, ErrorCode::PermissionDenied);
}

#[test]
fn an_app_outside_the_scope_is_refused_for_that_whatever_it_is() {
    let fake = running();
    let core = with_page("force-quit-scope", &fake);
    let invocation = invoke(&core, "desk", "force-quit");
    // One a Mac keeps running, one with no Dock icon and one that could be force quit.
    for pid in [300, HELPER, 412] {
        let mut params = force(pid);
        params["scope"] = control(Some(&[TEXTEDIT]));
        params["invocationId"] = json!(invocation);
        let why = call(&core, PAGE, "computer.apps.quit", params).unwrap_err();
        assert_eq!(why.code, ErrorCode::PermissionDenied, "{}", why.message);
        assert!(why.message.contains("scope"), "{}", why.message);
    }
    assert!(fake.acts().is_empty(), "{:?}", fake.acts());
}

#[test]
fn an_agents_run_of_the_command_waits_at_the_act() {
    let fake = running();
    let core = Arc::new(with_page("force-quit-agent", &fake));
    grant(&core, MIRA, control(None));
    let deliveries = core.events().subscribe_addressed();
    let invocation = invoke(&core, MIRA, "force-quit");
    let (card, denied) = held(&core, &deliveries, "deny", || force_for(&core, &invocation));
    assert_eq!(card.data()["risk"], "delete");
    assert_eq!(denied.unwrap_err().code, ErrorCode::PermissionDenied);
    assert!(runs(&fake, 530));
    let invocation = invoke(&core, MIRA, "force-quit");
    let (_, ended) = held(&core, &deliveries, "once", || force_for(&core, &invocation));
    ended.unwrap();
    assert!(!runs(&fake, 530));
}

#[cfg(unix)]
#[test]
fn what_the_apps_use_is_told_within_the_scope_and_the_limit() {
    let fake = running();
    let core = core(&home("apps-usage"), &fake);
    grant(&core, APP, see(None));
    let usage = |params: Value| call(&core, APP, "computer.apps.usage", params);
    // This test's own process is the one app of the fake's that truly runs, unless another of the
    // fake's numbers happens to be a process here.
    let own = u64::from(std::process::id());
    let all = usage(json!({ "limit": 50, "scope": see(None) })).unwrap();
    let apps = all["apps"].as_array().unwrap();
    let desk = apps.iter().find(|app| app["pid"] == own).unwrap();
    assert_eq!(
        (&desk["name"], &desk["bundleId"]),
        (&json!("endue"), &json!("ai.endue.desktop"))
    );
    assert!(desk["memory"].as_u64().unwrap() > 0 && desk["cpu"].as_f64().unwrap() >= 0.0);
    assert!(desk["processes"].as_u64().unwrap() >= 1);
    assert!(all["cores"].as_u64().unwrap() >= 1);
    assert!(!apps.iter().any(|app| app["pid"] == HELPER));
    let few = usage(json!({ "limit": 1, "scope": see(None) })).unwrap();
    assert_eq!(few["apps"].as_array().unwrap().len(), 1);
    let narrow = usage(json!({ "scope": see(Some(&["com.example.none"])) })).unwrap();
    assert_eq!(narrow["apps"], json!([]));
    let denied = call(
        &core,
        "example.other",
        "computer.apps.usage",
        json!({ "scope": see(None) }),
    );
    assert_eq!(denied.unwrap_err().code, ErrorCode::PermissionDenied);
}

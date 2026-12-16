//! Eris's brains as the person sets them (ADR 0712, #1411): connections they add, a work brain, a
//! fallback that is always there, only this computer, a way back, and keys that live in the OS
//! keychain only. The brains are examples/brain-echo under a name; connections come from a table.

#[path = "brain_connections/harness.rs"]
mod harness;

mod common;
mod support;

use std::sync::Arc;
use std::sync::atomic::Ordering;

use common::Echo;
use desk_brain::Brain;
use desk_core::{Brains, FALLBACK_LINE};
use desk_sys::keychain::Keychain;
use desk_sys::keychain::fake::FakeKeychain;
use harness::*;
use serde_json::{Value, json};
use support::{call, home, named as delivered};

const LOCAL_URL: &str = "http://127.0.0.1:1234/v1";
const CLOUD_URL: &str = "https://openrouter.ai/api/v1";

#[test]
fn a_connection_answers_as_erises_brain() {
    let echo = Echo::start();
    let (lab, router) = (named("lab", echo.url()), named("router", echo.url()));
    let endue = named("endue", echo.url());
    let table = Lab::default()
        .with("lab", lab.clone())
        .with("router", router.clone());
    let brains = Brains::default()
        .with_endue(endue.clone())
        .with_connections(Arc::new(table));
    let (core, deliveries) = core_on(brains, &home("brain-connections-answers"));
    add(&core, connection("lab", LOCAL_URL), None);
    add(&core, connection("router", CLOUD_URL), None);

    set(&core, "use", json!("connection:lab"));
    let expected =
        json!({ "mode": "local", "model": "qwen3", "brain": "custom", "connection": "lab" });
    assert_eq!(status(&core), expected);
    assert_eq!(turn(&core, &deliveries, "hi").1, "lab: hi");

    set(&core, "use", json!("connection:router"));
    let expected = json!({ "mode": "cloud", "brain": "custom", "connection": "router" });
    assert_eq!(status(&core), expected);
    assert_eq!(turn(&core, &deliveries, "hi").1, "router: hi");
    assert_eq!(endue.turns.load(Ordering::SeqCst), 0);
}

#[test]
fn a_turn_the_talk_brain_cannot_run_goes_to_the_work_brain_first() {
    let echo = Echo::start();
    let lab = named("lab", echo.url());
    let (codex, claude) = (named("codex", echo.url()), named("claude", echo.url()));
    let brains = Brains::default()
        .with_endue(refusing("endue", echo.url()))
        .with_codex(codex.clone())
        .with_claude(claude.clone())
        .with_connections(Arc::new(Lab::default().with("lab", lab.clone())));
    let (core, deliveries) = core_on(brains, &home("brain-connections-work"));
    add(&core, connection("lab", LOCAL_URL), None);
    set(&core, "work", json!("connection:lab"));

    let (_, answer) = turn(&core, &deliveries, "open the newest picture");
    assert!(answer.starts_with(FALLBACK_LINE), "{answer:?}");
    assert!(
        answer.ends_with("lab: open the newest picture"),
        "{answer:?}"
    );
    assert_eq!(codex.turns.load(Ordering::SeqCst), 0);
    assert_eq!(claude.turns.load(Ordering::SeqCst), 0);
    let status = status(&core);
    assert_eq!(status["brain"], "endue");
}

#[test]
fn the_desks_order_always_follows_the_persons_fallback() {
    let echo = Echo::start();
    let (codex, claude) = (named("codex", echo.url()), named("claude", echo.url()));
    let brains = Brains::default()
        .with_endue(closed())
        .with_codex(codex.clone())
        .with_claude(claude.clone())
        .with_connections(Arc::new(Lab::default().with("router", closed())));
    let (core, deliveries) = core_on(brains, &home("brain-connections-order"));
    add(&core, connection("router", CLOUD_URL), None);

    set(&core, "fallback", json!(["claude"]));
    assert!(turn(&core, &deliveries, "hi").1.ends_with("claude: hi"));
    assert_eq!(codex.turns.load(Ordering::SeqCst), 0);

    // The person's only brain cannot answer either: the desk's order goes on.
    set(&core, "fallback", json!(["connection:router"]));
    assert!(
        turn(&core, &deliveries, "again")
            .1
            .ends_with("codex: again")
    );
}

#[test]
fn an_empty_or_wrong_fallback_still_has_a_next_brain() {
    let echo = Echo::start();
    let codex = named("codex", echo.url());
    let brains = Brains::default()
        .with_endue(closed())
        .with_codex(codex.clone());
    let (core, deliveries) = core_on(brains, &home("brain-connections-empty"));
    for fallback in [json!([]), json!("nonsense"), json!(["connection:gone", 7])] {
        set(&core, "fallback", fallback.clone());
        let (_, answer) = turn(&core, &deliveries, "hi");
        assert!(answer.ends_with("codex: hi"), "{fallback}: {answer:?}");
    }
}

#[test]
fn a_brain_on_this_computer_never_falls_to_one_off_it() {
    let echo = Echo::start();
    let (claude, local) = (named("claude", echo.url()), named("local", echo.url()));
    let local_brain = local.clone();
    let table = Lab::default().with("lab", closed());
    let brains = Brains::default()
        .with_claude(claude.clone())
        .with_connections(Arc::new(table));
    let (core, deliveries) = core_on(brains.clone(), &home("brain-connections-here"));
    add(&core, connection("lab", LOCAL_URL), None);
    set(&core, "use", json!("connection:lab"));
    set(&core, "fallback", json!(["claude"]));
    let (kinds, _) = turn(&core, &deliveries, "hi");
    assert_eq!(kinds.last().map(String::as_str), Some("error"), "{kinds:?}");
    assert_eq!(claude.turns.load(Ordering::SeqCst), 0);

    // A brain on this computer is there: it answers.
    let brains = brains.with_local(move |_model: &str| Ok(local_brain.clone() as Arc<dyn Brain>));
    let (core, deliveries) = core_on(brains, &home("brain-connections-here-local"));
    add(&core, connection("lab", LOCAL_URL), None);
    set(&core, "use", json!("connection:lab"));
    set(&core, "fallback", json!(["claude"]));
    assert!(turn(&core, &deliveries, "hi").1.ends_with("local: hi"));
    assert_eq!(claude.turns.load(Ordering::SeqCst), 0);
}

#[test]
fn local_only_keeps_every_turn_on_this_computer() {
    let echo = Echo::start();
    let (endue, claude) = (named("endue", echo.url()), named("claude", echo.url()));
    let (local, lab) = (named("local", echo.url()), named("lab", echo.url()));
    let local_brain = local.clone();
    let brains = Brains::default()
        .with_endue(endue.clone())
        .with_claude(claude.clone())
        .with_local(move |_model: &str| Ok(local_brain.clone() as Arc<dyn Brain>))
        .with_connections(Arc::new(Lab::default().with("lab", lab.clone())));
    let (core, deliveries) = core_on(brains, &home("brain-connections-local-only"));
    add(&core, connection("lab", LOCAL_URL), None);
    set(&core, "use", json!("claude"));
    set(&core, "local-only", json!(true));

    assert_eq!(turn(&core, &deliveries, "hi").1, "local: hi");
    set(&core, "use", json!("connection:lab"));
    assert_eq!(turn(&core, &deliveries, "hi").1, "lab: hi");
    assert_eq!(endue.turns.load(Ordering::SeqCst), 0);
    assert_eq!(claude.turns.load(Ordering::SeqCst), 0);
}

#[test]
fn a_change_is_kept_and_revert_puts_it_back() {
    let echo = Echo::start();
    let brains = Brains::default()
        .with_endue(named("endue", echo.url()))
        .with_claude(named("claude", echo.url()))
        .with_connections(Arc::new(
            Lab::default().with("lab", named("lab", echo.url())),
        ));
    let home = home("brain-connections-revert");
    let (core, _deliveries) = core_on(brains, &home);
    let revert = || call(&core, "desk", "brain.revert", json!({ "scope": scope() })).unwrap();

    set(&core, "use", json!("claude"));
    add(&core, connection("lab", LOCAL_URL), None);
    set(&core, "use", json!("connection:lab"));
    assert_eq!(status(&core)["connection"], "lab");
    assert!(home.join("brains/brain-settings-history.json").exists());

    assert_eq!(revert(), json!({ "reverted": true, "keys": ["use"] }));
    assert_eq!(status(&core)["brain"], "claude");
    assert_eq!(
        revert(),
        json!({ "reverted": true, "keys": ["connections"] })
    );
    assert_eq!(revert(), json!({ "reverted": true, "keys": ["use"] }));
    assert_eq!(status(&core)["brain"], "endue");
    assert_eq!(revert(), json!({ "reverted": false, "keys": [] }));

    // Setting what is already set keeps nothing new.
    set(&core, "use", json!("claude"));
    set(&core, "use", json!("claude"));
    assert_eq!(revert(), json!({ "reverted": true, "keys": ["use"] }));
    assert_eq!(revert(), json!({ "reverted": false, "keys": [] }));
}

#[test]
fn a_connections_key_lives_in_the_keychain_only() {
    let echo = Echo::start();
    let keychain = Arc::new(FakeKeychain::new());
    let table = Arc::new(Lab::default().with("router", named("router", echo.url())));
    let brains = Brains::default()
        .with_endue(named("endue", echo.url()))
        .with_connections(table.clone())
        .with_keychain(Some(keychain.clone() as Arc<dyn Keychain>));
    let home = home("brain-connections-key");
    let (core, deliveries) = core_on(brains, &home);
    const KEY: &str = "sk-or-secret-0123456789";

    let added = add(&core, connection("router", CLOUD_URL), Some(KEY));
    assert_eq!(added["connection"]["hasKey"], true);
    assert_eq!(added["connection"]["onThisComputer"], false);
    assert_eq!(keychain.get("brain/router").unwrap().as_deref(), Some(KEY));

    set(&core, "use", json!("connection:router"));
    assert_eq!(turn(&core, &deliveries, "hi").1, "router: hi");
    // The brain is made with the key's name; the key itself never leaves the keychain.
    assert!(
        table
            .made
            .lock()
            .unwrap()
            .iter()
            .all(|(_, key)| key.as_deref() == Some("router"))
    );

    let setting = json!({ "key": "brain.connections" });
    let kept = call(&core, "desk", "settings.get", setting).unwrap();
    let listed = call(
        &core,
        "desk",
        "brain.connections.list",
        json!({ "scope": scope() }),
    )
    .unwrap();
    let found = listed["found"][0]["url"].clone();
    for text in [kept.to_string(), listed.to_string(), files(&home)] {
        assert!(!text.contains("secret"), "{text}");
    }
    assert_eq!(listed["connections"][0]["hasKey"], true);
    assert_eq!(found, "http://127.0.0.1:11434/v1");

    // Another caller may not change Eris's brains.
    let theirs = json!({ "scope": scope(), "connection": connection("x", CLOUD_URL), "key": "k" });
    let refused = call(&core, "endue.notes", "brain.connections.set", theirs).unwrap_err();
    assert_eq!(
        serde_json::to_value(refused.code).unwrap(),
        "permission_denied"
    );

    // A role that names it keeps it; then forgetting the key and deleting it.
    let delete = json!({ "scope": scope(), "id": "router" });
    let in_use = call(&core, "desk", "brain.connections.delete", delete.clone()).unwrap_err();
    assert!(in_use.message.contains("brain.use"), "{}", in_use.message);
    let forget = json!({ "scope": scope(), "connection": connection("router", CLOUD_URL), "forgetKey": true });
    let forgot = call(&core, "desk", "brain.connections.set", forget).unwrap();
    assert_eq!(forgot["connection"]["hasKey"], false);
    assert_eq!(keychain.get("brain/router").unwrap(), None);
    set(&core, "use", json!("endue"));
    add(&core, connection("router", CLOUD_URL), Some(KEY));
    call(&core, "desk", "brain.connections.delete", delete).unwrap();
    assert_eq!(keychain.get("brain/router").unwrap(), None);
    let listed = call(
        &core,
        "desk",
        "brain.connections.list",
        json!({ "scope": scope() }),
    )
    .unwrap();
    assert_eq!(listed["connections"], json!([]));
}

#[test]
fn a_role_naming_a_missing_connection_falls_back_and_is_told_once() {
    let echo = Echo::start();
    let endue = named("endue", echo.url());
    let brains = Brains::default()
        .with_endue(endue.clone())
        .with_connections(Arc::new(Lab::default()));
    let (core, deliveries) = core_on(brains, &home("brain-connections-missing"));
    set(&core, "use", json!("connection:gone"));

    status(&core);
    status(&core);
    let told = |deliveries| -> Vec<Value> {
        delivered(deliveries, "ui.notified")
            .into_iter()
            .map(|seen| seen.data().clone())
            .filter(|data| {
                data["body"]
                    .as_str()
                    .is_some_and(|b| b.contains("brain.use"))
            })
            .collect()
    };
    let notices = told(&deliveries);
    assert_eq!(notices.len(), 1, "{notices:?}");
    assert_eq!(notices[0]["level"], "warning");
    assert_eq!(turn(&core, &deliveries, "hi").1, "endue: hi");
    status(&core);
    assert_eq!(told(&deliveries), Vec::<Value>::new());
    assert_eq!(endue.turns.load(Ordering::SeqCst), 1);
}

/// Every file under the brains' folder and the settings, as one text.
fn files(home: &std::path::Path) -> String {
    let mut text = String::new();
    for dir in [home.join("brains"), home.to_path_buf()] {
        for entry in std::fs::read_dir(dir).into_iter().flatten().flatten() {
            if entry.path().is_file() {
                text.push_str(&std::fs::read_to_string(entry.path()).unwrap_or_default());
            }
        }
    }
    text
}

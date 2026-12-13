//! Acceptance tests of #1317 (ADR 0643): `system.access` answers what this computer lets the desk
//! use for each assistant feature, read from the sources the core already holds and never asking
//! the system; `system.accessOpen` opens a permission's page of the system's settings. Only the
//! desk (its runtime) calls either. Everything runs on desk-sys's and desk-computer's fakes.

mod support;

use std::sync::Arc;

use desk_computer::fake::FakeComputer;
use desk_core::Core;
use desk_sys::audio::Authorization;
use desk_sys::audio::fake::FakeInput;
use desk_sys::calendar::Authorization as CalendarAccess;
use desk_sys::calendar::fake::FakeCalendar;
use desk_sys::contacts::Authorization as ContactsAccess;
use desk_sys::contacts::fake::FakeContacts;
use desk_sys::hands::fake::FakeTracker;
use desk_sys::speech::fake::FakeRecogniser;
use desk_sys::system::fake::{Call, FakeSystem};
use desk_sys::system::{Pane, Privacy};
use serde_json::{Value, json};
use support::*;

const NEEDS: [&str; 10] = [
    "microphone",
    "speech",
    "accessibility",
    "screenRecording",
    "camera",
    "calendar",
    "reminders",
    "contacts",
    "automation",
    "notifications",
];

/// What automation reads as: the core has no reader for it on macOS, and nothing else has it.
fn automation() -> &'static str {
    if cfg!(target_os = "macos") {
        "unknown"
    } else {
        "unsupported"
    }
}

fn access(core: &Core) -> Vec<(String, String)> {
    let answer = call(core, "desk", "system.access", json!({})).unwrap();
    let needs = answer["needs"].as_array().unwrap().clone();
    needs
        .into_iter()
        .map(|n| {
            let need = n["need"].as_str().unwrap().to_owned();
            (need, n["state"].as_str().unwrap().to_owned())
        })
        .collect()
}

fn state(states: &[(String, String)], need: &str) -> String {
    let found = states.iter().find(|(n, _)| n == need);
    found.map(|(_, s)| s.clone()).unwrap_or_default()
}

fn full(tag: &str, system: &Arc<FakeSystem>) -> Core {
    Core::new(roots(&home(tag)))
        .with_audio(Arc::new(
            FakeInput::new().with_authorization(Authorization::Authorized),
        ))
        .with_speech(Arc::new(
            FakeRecogniser::new().with_authorization(Authorization::Denied),
        ))
        .with_computer(Arc::new(FakeComputer::new().with_permissions(true, false)))
        .with_hands(Arc::new(
            FakeTracker::new().with_authorization(Authorization::NotDetermined),
        ))
        .with_calendar(Arc::new(
            FakeCalendar::new().with_authorization(CalendarAccess::Restricted),
        ))
        .with_contacts(Arc::new(
            FakeContacts::new().with_authorization(ContactsAccess::Authorized),
        ))
        .with_system(Arc::clone(system) as _)
}

#[test]
fn each_need_answers_its_state_on_this_computer() {
    let system = Arc::new(FakeSystem::new());
    let core = full("access-states", &system);
    let states = access(&core);
    let names: Vec<&str> = states.iter().map(|(n, _)| n.as_str()).collect();
    assert_eq!(names, NEEDS, "every need, in a fixed order");
    assert_eq!(state(&states, "microphone"), "granted");
    assert_eq!(state(&states, "speech"), "denied");
    assert_eq!(state(&states, "accessibility"), "granted");
    assert_eq!(state(&states, "screenRecording"), "denied");
    assert_eq!(state(&states, "camera"), "notAsked");
    assert_eq!(state(&states, "calendar"), "restricted");
    assert_eq!(
        state(&states, "reminders"),
        "restricted",
        "Reminders follows Calendar"
    );
    assert_eq!(state(&states, "contacts"), "granted");
    assert_eq!(state(&states, "automation"), automation());
    assert_eq!(state(&states, "notifications"), "unknown");
    // Reading asks nothing of the system.
    assert!(system.calls().is_empty());
}

#[test]
fn a_need_without_its_source_is_unsupported() {
    let core = Core::new(roots(&home("access-none")));
    let states = access(&core);
    for need in [
        "microphone",
        "speech",
        "accessibility",
        "screenRecording",
        "camera",
        "calendar",
        "reminders",
        "contacts",
    ] {
        assert_eq!(state(&states, need), "unsupported", "{need}");
    }
    assert_eq!(state(&states, "automation"), automation());
    assert_eq!(state(&states, "notifications"), "unknown");
}

#[test]
fn opening_a_need_opens_its_os_page() {
    let system = Arc::new(FakeSystem::new());
    let core = full("access-open", &system);
    let opened = call(
        &core,
        "desk",
        "system.accessOpen",
        json!({ "need": "microphone" }),
    )
    .unwrap();
    assert_eq!(opened, json!({ "opened": true }));
    assert_eq!(
        system.calls(),
        vec![Call::Pane(Pane::Privacy(Privacy::Microphone))]
    );

    // A need this computer has not: nothing to open.
    let bare = Arc::new(FakeSystem::new());
    let core = Core::new(roots(&home("access-open-none"))).with_system(Arc::clone(&bare) as _);
    let opened = call(
        &core,
        "desk",
        "system.accessOpen",
        json!({ "need": "camera" }),
    )
    .unwrap();
    assert_eq!(opened, json!({ "opened": false }));
    assert!(bare.calls().is_empty());

    // A system with no way to open its pages answers false too.
    let lacking = Arc::new(FakeSystem::new().lacking("open_pane"));
    let core = full("access-open-lacking", &lacking);
    let opened = call(
        &core,
        "desk",
        "system.accessOpen",
        json!({ "need": "contacts" }),
    )
    .unwrap();
    assert_eq!(opened, json!({ "opened": false }));
}

#[test]
fn only_the_desk_reads_and_opens_them() {
    let system = Arc::new(FakeSystem::new());
    let core = full("access-callers", &system);
    for caller in ["endue.system", "agent:eris"] {
        let read = call(&core, caller, "system.access", json!({}));
        assert_eq!(code(read), "permission_denied", "{caller}");
        let params = json!({ "need": "microphone" });
        let open = call(&core, caller, "system.accessOpen", params);
        assert_eq!(code(open), "permission_denied", "{caller}");
    }
    assert!(system.calls().is_empty());
}

fn code(answer: Result<Value, desk_bridge::BridgeError>) -> String {
    let error = answer.expect_err("refused");
    serde_json::to_value(error.code)
        .unwrap()
        .as_str()
        .unwrap()
        .to_owned()
}

//! Acceptance tests of #1347 (ADR 0644): `system.accessOpen` on a need the system never asked
//! about asks the source for it (the system's own prompt), since the system lists an app on its
//! privacy page only once the app has asked; a need asked before still opens its page. Everything
//! runs on desk-sys's fakes, whose prompt answers yes.

mod support;

use std::sync::Arc;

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
use serde_json::json;
use support::*;

fn state(core: &Core, need: &str) -> String {
    let answer = call(core, "desk", "system.access", json!({})).unwrap();
    let needs = answer["needs"].as_array().unwrap().clone();
    let found = needs.into_iter().find(|n| n["need"] == need).unwrap();
    found["state"].as_str().unwrap().to_owned()
}

#[test]
fn opening_a_need_never_asked_asks_for_it() {
    let system = Arc::new(FakeSystem::new());
    let contacts = Arc::new(FakeContacts::new().with_authorization(ContactsAccess::NotDetermined));
    let never = Authorization::NotDetermined;
    let core = Core::new(roots(&home("access-ask")))
        .with_audio(Arc::new(FakeInput::new().with_authorization(never)))
        .with_speech(Arc::new(FakeRecogniser::new().with_authorization(never)))
        .with_hands(Arc::new(FakeTracker::new().with_authorization(never)))
        .with_calendar(Arc::new(
            FakeCalendar::new().with_authorization(CalendarAccess::NotDetermined),
        ))
        .with_contacts(Arc::clone(&contacts) as _)
        .with_system(Arc::clone(&system) as _);
    for need in ["microphone", "speech", "camera", "calendar", "contacts"] {
        assert_eq!(state(&core, need), "notAsked", "{need} before");
        let opened = call(&core, "desk", "system.accessOpen", json!({ "need": need })).unwrap();
        assert_eq!(opened, json!({ "opened": true, "asked": true }), "{need}");
        // The fakes' prompt answers yes.
        assert_eq!(state(&core, need), "granted", "{need} after");
    }
    assert_eq!(contacts.asked(), 1, "the system's prompt, once");
    assert!(system.calls().is_empty(), "no page was opened");
}

#[test]
fn a_need_asked_before_still_opens_its_page() {
    let system = Arc::new(FakeSystem::new());
    let core = Core::new(roots(&home("access-ask-denied")))
        .with_audio(Arc::new(
            FakeInput::new().with_authorization(Authorization::Denied),
        ))
        .with_system(Arc::clone(&system) as _);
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
}

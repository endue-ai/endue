//! Acceptance tests of ADR 0827: each page of the system's settings that `system.accessOpen` opens
//! goes to the shell's guide (`Core::set_settings_guide`), which docks the desk's icon under the
//! system's window for the person to drag into its list. A need the system asked about instead, one
//! this computer has not, and a page that did not open go nowhere. Everything runs on desk-sys's and
//! desk-computer's fakes.

mod support;

use std::sync::{Arc, Mutex};

use desk_bridge::SystemNeed;
use desk_computer::fake::FakeComputer;
use desk_core::{Core, SettingsGuide};
use desk_sys::audio::Authorization;
use desk_sys::audio::fake::FakeInput;
use desk_sys::system::fake::FakeSystem;
use serde_json::json;
use support::*;

/// A guide that keeps the pages it was handed.
#[derive(Default)]
struct Pages(Mutex<Vec<SystemNeed>>);

impl SettingsGuide for Pages {
    fn opened(&self, need: SystemNeed) {
        self.0.lock().unwrap().push(need);
    }
}

impl Pages {
    fn seen(&self) -> Vec<SystemNeed> {
        self.0.lock().unwrap().clone()
    }
}

fn open(core: &Core, need: &str) -> serde_json::Value {
    call(core, "desk", "system.accessOpen", json!({ "need": need })).unwrap()
}

fn guided(tag: &str, system: &Arc<FakeSystem>, pages: &Arc<Pages>) -> Core {
    let core = Core::new(roots(&home(tag)))
        .with_audio(Arc::new(
            FakeInput::new().with_authorization(Authorization::NotDetermined),
        ))
        .with_computer(Arc::new(FakeComputer::new().with_permissions(false, false)))
        .with_system(Arc::clone(system) as _);
    core.set_settings_guide(Some(Arc::clone(pages) as _));
    core
}

#[test]
fn each_page_that_opens_goes_to_the_guide() {
    let (system, pages) = (Arc::new(FakeSystem::new()), Arc::new(Pages::default()));
    let core = guided("guide-opens", &system, &pages);
    assert_eq!(open(&core, "accessibility"), json!({ "opened": true }));
    assert_eq!(open(&core, "screenRecording"), json!({ "opened": true }));
    assert_eq!(
        pages.seen(),
        [SystemNeed::Accessibility, SystemNeed::ScreenRecording]
    );
}

#[test]
fn a_need_asked_lacking_or_unopened_goes_nowhere() {
    let (system, pages) = (Arc::new(FakeSystem::new()), Arc::new(Pages::default()));
    let core = guided("guide-asked", &system, &pages);
    // Never asked: the system's own prompt asks, and no page opens.
    assert_eq!(
        open(&core, "microphone"),
        json!({ "opened": true, "asked": true })
    );
    // This computer has no camera: nothing opens.
    assert_eq!(open(&core, "camera"), json!({ "opened": false }));
    assert!(pages.seen().is_empty(), "{:?}", pages.seen());

    // A system with no way to open its pages guides nothing either.
    let lacking = Arc::new(FakeSystem::new().lacking("open_pane"));
    let core = guided("guide-lacking", &lacking, &pages);
    assert_eq!(open(&core, "accessibility"), json!({ "opened": false }));
    assert!(pages.seen().is_empty(), "{:?}", pages.seen());
}

#[test]
fn without_a_guide_or_after_it_is_taken_away_pages_still_open() {
    let (system, pages) = (Arc::new(FakeSystem::new()), Arc::new(Pages::default()));
    let core = guided("guide-away", &system, &pages);
    core.set_settings_guide(None);
    assert_eq!(open(&core, "accessibility"), json!({ "opened": true }));
    assert!(pages.seen().is_empty());
}

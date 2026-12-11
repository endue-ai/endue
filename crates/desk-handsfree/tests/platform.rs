//! Acceptance tests of #1126: hands-free use works wherever computer use does, and says so where
//! it does not. Asked of desk-computer at runtime, not of the platform the desk was built for.

#[cfg(not(target_os = "macos"))]
use std::sync::Arc;

use desk_computer::fake::FakeComputer;
#[cfg(not(target_os = "macos"))]
use desk_computer::{Action, Control, Verdict};
use desk_handsfree::computer_use;
#[cfg(not(target_os = "macos"))]
use desk_handsfree::{Heard, NoScreen, Session};
#[cfg(not(target_os = "macos"))]
use desk_memory::learned::LocalLessons;
#[cfg(not(target_os = "macos"))]
use desk_spoken::{Lang, builtin};
#[cfg(not(target_os = "macos"))]
use desk_sys::system::fake::{Call, FakeSystem};

#[test]
fn a_computer_with_computer_use_is_operated_hands_free() {
    assert_eq!(computer_use(&FakeComputer::new()), Ok(()));
}

/// Off macOS, until ED-24 and ED-25 land, desk-computer's own computer answers `unsupported`.
#[cfg(not(target_os = "macos"))]
#[test]
fn hands_free_says_where_computer_use_is_not_here() {
    let computer = desk_computer::os();
    if computer_use(computer.as_ref()).is_ok() {
        // This platform's computer use has landed: nothing to say.
        return;
    }
    let said = computer_use(computer.as_ref()).unwrap_err();
    assert!(said.contains("cannot operate other apps"), "{said}");
    assert!(said.contains("Eris takes the rest"), "{said}");

    let dir = std::env::temp_dir().join(format!("desk-handsfree-here-{}", std::process::id()));
    let system = Arc::new(FakeSystem::new());
    let session = Session::new(
        Lang::En,
        Arc::new(Control::new(computer, |_: &Action| Verdict::Allow)),
        builtin().unwrap(),
        Arc::new(LocalLessons::open(&dir).unwrap()),
        system.clone(),
        Arc::new(NoScreen),
    );
    // A command computer use would run goes to Eris instead of failing without a word.
    let heard = session.hear("scroll down", true);
    assert!(matches!(heard, Heard::Eris { .. }), "{heard:?}");
    // What the system does without computer use still runs.
    session.hear("louder", true);
    assert_eq!(system.calls(), [Call::Volume(60)]);
    let _ = std::fs::remove_dir_all(&dir);
}

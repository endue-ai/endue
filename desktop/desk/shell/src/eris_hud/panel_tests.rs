//! The island's window is made a panel only where that is safe, and takes the keys only while the
//! person types on it.

use objc2::runtime::{AnyClass, Bool};
use objc2::{msg_send, sel};

use super::mac::{PANEL, TYPING, panel_class, same_size};

#[test]
fn winits_window_is_made_a_panel_only_while_neither_adds_memory_to_the_other() {
    let window = AnyClass::get(c"NSWindow").expect("AppKit is linked");
    let panel = AnyClass::get(c"NSPanel").expect("AppKit is linked");
    assert!(
        same_size(window, panel),
        "NSPanel adds no instance variables to NSWindow on this SDK"
    );
    let ours = panel_class().expect("the panel class registers");
    assert_eq!(ours.name(), PANEL);
    assert_eq!(ours.superclass().map(AnyClass::name), Some(c"NSPanel"));
    assert!(same_size(window, ours));
    // Registered once, however often the island's window is made.
    assert_eq!(panel_class().map(|c| c as *const _), Some(ours as *const _));
}

#[test]
#[allow(unsafe_code)]
fn the_panel_may_become_key_only_while_the_person_types_and_is_never_main() {
    let ours = panel_class().expect("the panel class registers");
    for method in [
        sel!(canBecomeKeyWindow),
        sel!(canBecomeMainWindow),
        sel!(setStyleMask:),
    ] {
        assert!(ours.instance_method(method).is_some(), "{method:?}");
    }
    // SAFETY: an object of the panel's class that is never set up as a window: the two methods
    // asked read nothing of it, and it is never let go, since a window lets go of what it holds.
    let (before, typing, after, main) = unsafe {
        let bare: *mut objc2::runtime::AnyObject = msg_send![ours, alloc];
        let key = || -> Bool { msg_send![bare, canBecomeKeyWindow] };
        let before = key();
        TYPING.set(true);
        let typing = key();
        TYPING.set(false);
        let main: Bool = msg_send![bare, canBecomeMainWindow];
        (before, typing, key(), main)
    };
    assert!(!before.as_bool());
    assert!(typing.as_bool());
    assert!(!after.as_bool());
    assert!(!main.as_bool());
}

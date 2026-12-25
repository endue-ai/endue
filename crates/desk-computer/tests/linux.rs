//! The real Linux computer. Without a graphical session (CI, a console), every call answers
//! `unsupported` and says what is missing, through `Control` too. The `#[ignore]`d checks read a
//! real session, read only, run by hand in a Wayland and in an X11 session (`docs/qa/`):
//! `cargo test -p desk-computer --test linux -- --ignored --nocapture`. Nothing here posts input,
//! performs an action or launches an app; on Wayland the portal may show its dialog once.
#![cfg(target_os = "linux")]

use desk_computer::ax::{Budget, ElementRef, Query};
use desk_computer::permissions::Permission;
use desk_computer::screen::{Capture, Target, WindowScope};
use desk_computer::{Action, Control, Error, ErrorCode, Verdict};

fn has_session() -> bool {
    ["WAYLAND_DISPLAY", "DISPLAY"]
        .iter()
        .any(|name| std::env::var_os(name).is_some_and(|v| !v.is_empty()))
}

#[test]
fn without_a_session_every_call_says_so() {
    if has_session() {
        eprintln!("skipped: this process has a graphical session");
        return;
    }
    let computer = desk_computer::os();
    let app = ElementRef::app(1);
    let calls: Vec<Option<Error>> = vec![
        computer.permissions().err(),
        computer.request(Permission::Accessibility).err(),
        computer.open_settings(Permission::ScreenRecording).err(),
        computer.displays().err(),
        computer.windows(WindowScope::All).err(),
        computer.screenshot(&Capture::of(Target::MainDisplay)).err(),
        computer.focused().err(),
        computer.tree(&app, Budget::default()).err(),
        computer.find(&app, &Query::any(), Budget::default()).err(),
        computer.apps().err(),
        computer.pointer_position().err(),
    ];
    for (index, error) in calls.into_iter().enumerate() {
        let error = error.unwrap_or_else(|| panic!("call {index} answered"));
        assert_eq!(error.code, ErrorCode::Unsupported, "call {index}");
        assert!(
            error.message.contains("WAYLAND_DISPLAY") && error.message.contains("DISPLAY"),
            "call {index}: {}",
            error.message
        );
    }
    let control = Control::new(computer, |_: &Action| Verdict::Allow);
    let typed = control.text("hi").unwrap_err();
    assert_eq!(typed.code, ErrorCode::Unsupported);
    assert!(
        typed.message.contains("graphical session"),
        "{}",
        typed.message
    );
}

#[test]
#[ignore = "reads this session's permissions, displays and apps"]
fn the_session_is_read() {
    let computer = desk_computer::os();
    let permissions = computer.permissions().unwrap();
    eprintln!(
        "accessibility: {}, screen recording: {}",
        permissions.accessibility, permissions.screen_recording
    );
    match computer.displays() {
        Ok(displays) => {
            assert!(!displays.is_empty());
            assert!(displays[0].main, "the main display comes first");
            eprintln!("{} displays: {:?}", displays.len(), displays[0].bounds);
        }
        Err(e) => {
            assert_eq!(e.code, ErrorCode::PermissionDenied, "{}", e.message);
            eprintln!("displays: {}", e.message);
        }
    }
    let apps = computer.apps().unwrap();
    assert!(!apps.is_empty(), "the fixture app, at least, is running");
    assert!(apps.iter().filter(|a| a.active).count() <= 1);
    for app in &apps {
        eprintln!("{} {} {:?}", app.pid, app.name, app.bundle_id);
    }
    match computer.windows(WindowScope::OnScreen) {
        Ok(windows) => eprintln!("{} windows on screen", windows.len()),
        Err(e) => eprintln!("windows: {}", e.message),
    }
}

#[test]
#[ignore = "reads the focused app's accessibility tree"]
fn the_focused_apps_tree_is_read() {
    let computer = desk_computer::os();
    let focus = computer.focused().unwrap();
    eprintln!("focused: {} (pid {})", focus.app.name, focus.app.pid);
    let tree = computer
        .tree(&ElementRef::app(focus.app.pid), Budget::new(6, 300))
        .unwrap();
    assert_eq!(tree.root.element.role, "AXApplication");
    assert!(tree.nodes >= 1);
    let buttons = computer
        .find(
            &ElementRef::app(focus.app.pid),
            &Query::any().role("button"),
            Budget::default(),
        )
        .unwrap();
    eprintln!("{} nodes, {} buttons", tree.nodes, buttons.len());
}

#[test]
#[ignore = "captures the main display; on Wayland the portal may ask once"]
fn a_screenshot_of_the_main_display() {
    let computer = desk_computer::os();
    let shot = computer
        .screenshot(&Capture::of(Target::MainDisplay).fit(1280, 1280))
        .unwrap();
    assert!(shot.width <= 1280 && shot.height <= 1280);
    assert!(shot.png.starts_with(b"\x89PNG"));
    eprintln!(
        "{}×{} px at {}× over {}",
        shot.width, shot.height, shot.scale, shot.bounds
    );
}

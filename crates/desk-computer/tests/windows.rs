//! The real Windows computer. Ignored by default; run by hand on Windows:
//! `cargo test -p desk-computer --test windows -- --ignored --test-threads=1`.
//!
//! The read-only checks read permissions, displays, the window list, apps, a screenshot of the
//! primary display and the foreground app's tree; they post nothing. `notepad_is_driven_end_to_end`
//! is the fixture run: it launches Notepad, types Korean text into it through `Control`, reads it
//! back through UI Automation and asks Notepad to close without saving. It moves the person's
//! pointer and keyboard focus: run it on a test machine, with nothing open in Notepad.
#![cfg(target_os = "windows")]

use std::thread;
use std::time::{Duration, Instant};

use desk_computer::apps::{AppOp, Launch};
use desk_computer::ax::{AxAction, Budget, ElementRef, Query, Setting};
use desk_computer::screen::{Capture, Target, WindowScope};
use desk_computer::{Action, Control, Verdict};

#[test]
#[ignore = "reads this computer's permissions"]
fn the_permissions_are_granted_on_windows() {
    let computer = desk_computer::os();
    let permissions = computer.permissions().unwrap();
    assert!(permissions.accessibility && permissions.screen_recording);
    assert!(
        permissions
            .bundle_id
            .as_deref()
            .is_some_and(|name| name.to_ascii_lowercase().ends_with(".exe"))
    );
}

#[test]
#[ignore = "reads this computer's displays and windows"]
fn the_displays_and_the_window_list_are_read() {
    let computer = desk_computer::os();
    let displays = computer.displays().unwrap();
    assert!(!displays.is_empty());
    assert!(displays[0].main, "the primary display comes first");
    assert_eq!(
        displays[0].bounds.origin(),
        desk_computer::Point::new(0.0, 0.0)
    );
    assert!(
        displays
            .iter()
            .all(|d| d.bounds.is_usable() && d.scale == 1.0)
    );
    let windows = computer.windows(WindowScope::OnScreen).unwrap();
    assert!(!windows.is_empty(), "the taskbar is a window");
    assert!(windows.iter().all(|w| w.pid > 0 && w.on_screen));
    let all = computer.windows(WindowScope::All).unwrap();
    assert!(all.len() >= windows.len());
    eprintln!(
        "{} displays, {} windows on screen ({} titled), {} in all",
        displays.len(),
        windows.len(),
        windows.iter().filter(|w| w.title.is_some()).count(),
        all.len()
    );
}

#[test]
#[ignore = "reads this computer's apps"]
fn the_running_apps_are_listed() {
    let apps = desk_computer::os().apps().unwrap();
    assert!(apps.iter().any(|a| {
        a.bundle_id
            .as_deref()
            .is_some_and(|id| id.eq_ignore_ascii_case("explorer.exe"))
    }));
    assert!(apps.iter().filter(|a| a.active).count() <= 1);
    eprintln!(
        "{} apps, {} regular",
        apps.len(),
        apps.iter().filter(|a| a.regular).count()
    );
}

#[test]
#[ignore = "captures this computer's primary display"]
fn a_screenshot_of_the_primary_display() {
    let computer = desk_computer::os();
    let shot = computer
        .screenshot(&Capture::of(Target::MainDisplay).fit(1280, 1280))
        .unwrap();
    assert!(shot.png.starts_with(b"\x89PNG\r\n\x1a\n"));
    assert!(shot.width <= 1280 && shot.height <= 1280 && shot.width > 0);
    let windows = computer.windows(WindowScope::OnScreen).unwrap();
    if let Some(window) = windows
        .iter()
        .find(|w| w.title.is_some() && w.bounds.is_usable())
    {
        let one = computer
            .screenshot(&Capture::of(Target::Window(window.id)).fit(800, 800))
            .unwrap();
        assert_eq!(one.bounds, window.bounds);
    }
}

#[test]
#[ignore = "reads the foreground app's interface"]
fn the_foreground_apps_tree_is_read() {
    let computer = desk_computer::os();
    let focus = computer.focused().unwrap();
    let tree = computer
        .tree(&ElementRef::app(focus.app.pid), Budget::new(3, 200))
        .unwrap();
    assert_eq!(tree.root.element.role, "AXApplication");
    assert!(tree.nodes >= 1 && tree.nodes <= 200);
    eprintln!(
        "{}: {} elements, focused window {:?}",
        focus.app.name,
        tree.nodes,
        focus.window.and_then(|w| w.title)
    );
}

fn wait_for<T>(what: &str, mut probe: impl FnMut() -> Option<T>) -> T {
    let deadline = Instant::now() + Duration::from_secs(15);
    loop {
        if let Some(found) = probe() {
            return found;
        }
        assert!(Instant::now() < deadline, "{what} did not happen in 15 s");
        thread::sleep(Duration::from_millis(200));
    }
}

#[test]
#[ignore = "launches Notepad and types into it: run by hand on a test machine"]
fn notepad_is_driven_end_to_end() {
    let control = Control::new(desk_computer::os(), |_: &Action| Verdict::Allow);
    let computer = control.computer().clone();
    let app = control
        .act(Action::Launch(Launch::BundleId("notepad.exe".into())))
        .unwrap()
        .app
        .unwrap();
    let root = ElementRef::app(app.pid);
    let editor = wait_for("Notepad's text area", || {
        ["document", "edit"].iter().find_map(|role| {
            computer
                .find(
                    &root,
                    &Query::any().role(*role).limit(1),
                    Budget::new(12, 2000),
                )
                .ok()?
                .into_iter()
                .next()
        })
    });
    let editor_ref = editor.reference(app.pid);
    control
        .act(Action::Set {
            element: editor_ref.clone(),
            setting: Setting::Focused(true),
        })
        .unwrap();
    control.text("안녕하세요, endue 1").unwrap();
    let typed = wait_for("the typed text", || {
        let value = computer
            .find(
                &root,
                &Query::any().role(&editor.role).limit(5),
                Budget::new(12, 2000),
            )
            .ok()?
            .into_iter()
            .find_map(|e| e.value)?;
        value.contains("안녕하세요, endue 1").then_some(value)
    });
    eprintln!("Notepad holds {typed:?}");
    control
        .act(Action::App {
            pid: app.pid,
            op: AppOp::Quit,
        })
        .unwrap();
    // Notepad may ask to save: answer Don't save.
    thread::sleep(Duration::from_secs(1));
    if let Ok(found) = computer.find(
        &root,
        &Query::any().role("button").title("save"),
        Budget::new(12, 2000),
    ) && let Some(dont) = found
        .into_iter()
        .find(|b| b.label().is_some_and(|l| l.contains("Don")))
    {
        control
            .act(Action::Perform {
                element: dont.reference(app.pid),
                action: AxAction::Press,
            })
            .unwrap();
    }
}

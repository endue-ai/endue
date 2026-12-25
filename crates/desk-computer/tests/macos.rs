//! The real macOS computer: permission status, displays, the window list, apps and an app's icon, a
//! screenshot of the main display and the frontmost app's tree when the OS allows them, all read only,
//! and the arrow, hidden for a moment. Ignored by default; run by hand on a Mac:
//! `cargo test -p desk-computer --test macos -- --ignored`. Nothing here posts input, performs an
//! action, prompts or opens System Settings. Without a permission the checks that need it assert the
//! `permission_denied` instead and say so. How long each reading takes on this Mac:
//! `cargo test --release -p desk-computer --test macos -- --ignored how_long --nocapture`.
//!
//! The arrow (ADR 0925) is for the person to watch, with another app in front:
//! `cargo test -p desk-computer --test macos -- --ignored arrow --test-threads=1`.
#![cfg(target_os = "macos")]

use std::process::Command;
use std::time::{Duration, Instant};

use desk_computer::ax::{Budget, ElementRef};
use desk_computer::picture::Picture;
use desk_computer::screen::{Capture, Screenshot, Target, Window, WindowScope};
use desk_computer::{Error, ErrorCode};

#[test]
#[ignore = "reads this Mac's TCC status"]
fn the_permission_status_is_reported() {
    let permissions = desk_computer::os().permissions().unwrap();
    eprintln!(
        "accessibility: {}, screen recording: {}, asked about: {}",
        permissions.accessibility,
        permissions.screen_recording,
        permissions
            .bundle_id
            .as_deref()
            .unwrap_or("the launching terminal")
    );
}

#[test]
#[ignore = "reads this Mac's displays and windows"]
fn the_displays_and_the_window_list_are_read() {
    let computer = desk_computer::os();
    let displays = computer.displays().unwrap();
    if displays.is_empty() {
        eprintln!("skipped: every display of this Mac sleeps, and only those that draw are told");
        return;
    }
    assert!(displays[0].main, "the main display comes first");
    assert_eq!(displays.iter().filter(|d| d.main).count(), 1);
    for display in &displays {
        assert!(
            display.bounds.is_usable() && display.scale >= 1.0,
            "{display:?}"
        );
    }
    let windows = computer.windows(WindowScope::OnScreen).unwrap();
    assert!(!windows.is_empty(), "the menu bar is a window");
    assert!(windows.iter().all(|w| w.pid > 0 && w.on_screen));
    let all = computer.windows(WindowScope::All).unwrap();
    assert!(all.len() >= windows.len());
    let titled = windows.iter().filter(|w| w.title.is_some()).count();
    eprintln!(
        "{} displays ({}× main), {} windows on screen ({titled} titled), {} in all",
        displays.len(),
        displays[0].scale,
        windows.len(),
        all.len()
    );
    if !computer.permissions().unwrap().screen_recording {
        assert_eq!(titled, 0, "titles stay hidden without Screen Recording");
    }
}

#[test]
#[ignore = "reads this Mac's running apps"]
fn the_running_apps_are_listed() {
    let apps = desk_computer::os().apps().unwrap();
    assert!(
        apps.iter()
            .any(|a| a.bundle_id.as_deref() == Some("com.apple.finder"))
    );
    assert!(apps.iter().filter(|a| a.active).count() <= 1);
    eprintln!(
        "{} apps, {} regular",
        apps.len(),
        apps.iter().filter(|a| a.regular).count()
    );
}

#[test]
#[ignore = "draws an installed app's icon"]
fn an_apps_icon_is_a_square_png() {
    let os = desk_computer::os();
    let png = os
        .icon("com.apple.finder", 64)
        .unwrap()
        .expect("Finder has an icon");
    assert_eq!(&png[..8], b"\x89PNG\r\n\x1a\n");
    // The size sits in the IHDR chunk: width then height, big-endian.
    let side = |at: usize| u32::from_be_bytes(png[at..at + 4].try_into().unwrap());
    assert_eq!((side(16), side(20)), (64, 64));
    assert_eq!(os.icon("com.example.not-installed", 64).unwrap(), None);
    eprintln!("Finder's icon: {} bytes", png.len());
}

#[test]
#[ignore = "captures this Mac's main display when Screen Recording is granted"]
fn a_screenshot_of_the_main_display() {
    let computer = desk_computer::os();
    let capture = Capture::of(Target::MainDisplay).fit(1280, 1280);
    if !computer.permissions().unwrap().screen_recording {
        let error = computer.screenshot(&capture).unwrap_err();
        assert_eq!(error.code, ErrorCode::PermissionDenied);
        eprintln!("skipped the capture: {}", error.message);
        return;
    }
    let shot = computer.screenshot(&capture).unwrap();
    assert!(shot.png.starts_with(b"\x89PNG\r\n\x1a\n"));
    assert!(shot.width <= 1280 && shot.height <= 1280 && shot.width > 0);
    assert!(shot.scale > 0.0);
    eprintln!(
        "{}×{} px at {:.3} px/pt over {}, {} bytes",
        shot.width,
        shot.height,
        shot.scale,
        shot.bounds,
        shot.png.len()
    );
}

#[test]
#[ignore = "takes three pictures of each of three windows of this Mac"]
fn a_window_looks_the_same_by_what_is_kept_of_its_first_picture() {
    let computer = desk_computer::os();
    if !computer.permissions().unwrap().screen_recording {
        eprintln!("skipped: no Screen Recording");
        return;
    }
    let windows = computer.windows(WindowScope::OnScreen).unwrap();
    let seen = |w: &&Window| w.layer == 0 && w.bounds.width > 400.0 && w.alpha > 0.0;
    let mut still = 0;
    for window in windows.iter().filter(seen).take(3) {
        let capture = Capture::of(Target::Window(window.id)).fit(1280, 800);
        let shot = || computer.screenshot(&capture).unwrap();
        let (first, second, third) = (shot(), shot(), shot());
        assert_eq!((first.width, first.height), (second.width, second.height));
        let same = |a: &Screenshot, b: &Screenshot| {
            let of = |shot| Picture::of(shot).unwrap();
            of(a).same_but_for_a_cursor(&of(b))
        };
        // One that plays something is another each time, and tells nothing of this.
        if same(&second, &third) {
            assert!(
                same(&first, &second),
                "the kept filter pictures it another way"
            );
            still += 1;
        }
    }
    eprintln!("{still} of them stood still, and looked the same each time");
}

#[test]
#[ignore = "reads the frontmost app's interface when Accessibility is granted"]
fn the_frontmost_apps_tree_is_read() {
    let computer = desk_computer::os();
    if !computer.permissions().unwrap().accessibility {
        let error = computer.focused().unwrap_err();
        assert_eq!(error.code, ErrorCode::PermissionDenied);
        eprintln!("skipped the tree: {}", error.message);
        return;
    }
    let focus = computer.focused().unwrap();
    let tree = computer
        .tree(&ElementRef::app(focus.app.pid), Budget::new(3, 200))
        .unwrap();
    assert!(tree.nodes >= 1 && tree.nodes <= 200);
    assert_eq!(tree.root.element.role, "AXApplication");
    eprintln!(
        "{}: {} elements, truncated {}, focused window {:?}",
        focus.app.name,
        tree.nodes,
        tree.truncated,
        focus.window.and_then(|w| w.title)
    );
}

#[test]
#[ignore = "reads the open apps, and each element once more by its path"]
fn an_element_is_found_again_by_its_path() {
    let computer = desk_computer::os();
    if !computer.permissions().unwrap().accessibility {
        eprintln!("skipped: no Accessibility");
        return;
    }
    let own = i32::try_from(std::process::id()).unwrap();
    let apps = computer.apps().unwrap().into_iter();
    for app in apps.filter(|app| app.regular && app.pid != own).take(8) {
        let budget = Budget::new(10, 60).bare();
        let Ok(tree) = computer.tree(&ElementRef::app(app.pid), budget) else {
            continue;
        };
        let elements: Vec<_> = tree
            .root
            .flatten()
            .into_iter()
            .map(|n| &n.element)
            .collect();
        // What it is by the walk, by its own path, and once more by the walk: an app that changes
        // meanwhile says nothing of either.
        let role = |path: &[u32]| {
            let target = ElementRef::new(app.pid, path.to_vec());
            let one = computer.tree(&target, Budget::new(0, 1)).ok()?;
            Some((one.root.element.role.clone(), one.root.element.frame))
        };
        let other = elements
            .iter()
            .filter(|e| role(&e.path) != Some((e.role.clone(), e.frame)))
            .count();
        eprintln!(
            "{}: {} elements, {other} not the same",
            app.name,
            elements.len()
        );
        assert!(other * 10 <= elements.len(), "{}", app.name);
    }
}

#[test]
#[ignore = "reads this Mac's apps and windows"]
fn the_app_in_front_is_one_the_person_sees() {
    let computer = desk_computer::os();
    let front = computer.front_app().unwrap().expect("an app has the front");
    // With the pointer on another device Universal Control has the keys here, and no window (ADR 1010).
    let windows = computer.windows(WindowScope::OnScreen).unwrap();
    let shown = (windows.iter())
        .filter(|w| w.pid == front.pid && w.bounds.width >= 80.0 && w.bounds.height >= 60.0)
        .count();
    eprintln!(
        "in front: an ordinary app: {}, windows on the screen: {shown}",
        front.regular
    );
    assert!(
        front.regular || shown > 0,
        "pid {} shows nothing",
        front.pid
    );
    let apps = computer.apps().unwrap();
    let active: Vec<i32> = (apps.iter().filter(|app| app.active))
        .map(|app| app.pid)
        .collect();
    assert_eq!(active, [front.pid], "the list says so too");
    match computer.focused() {
        Ok(focus) => assert_eq!(focus.app.pid, front.pid, "so does what has the keys"),
        Err(error) => assert_eq!(error.code, ErrorCode::PermissionDenied, "{error:?}"),
    }
}

/// The middle one of five times `read` took, and how many it read; what the system said, if it failed.
fn middle(read: impl Fn() -> Result<usize, Error>) -> String {
    let mut took = Vec::new();
    let mut count = 0;
    for _ in 0..5 {
        let from = Instant::now();
        match read() {
            Ok(read) => count = read,
            Err(error) => return format!("{:?}: {}", error.code, error.message),
        }
        took.push(from.elapsed());
    }
    took.sort();
    format!("{:.1} ms, {count}", took[2].as_secs_f64() * 1000.0)
}

#[test]
#[ignore = "reads every open app for half a minute, and prints how long each reading takes"]
fn how_long_each_reading_takes() {
    let computer = desk_computer::os();
    let row = |what: &str, took: String| println!("{what:<44} {took}");
    row("every running app", middle(|| Ok(computer.apps()?.len())));
    let front = || Ok(computer.front_app()?.map_or(0, |_| 1));
    row("the app in front alone", middle(front));
    for (what, scope) in [
        ("the windows on the screen", WindowScope::OnScreen),
        ("every window", WindowScope::All),
    ] {
        row(what, middle(|| Ok(computer.windows(scope)?.len())));
    }
    row(
        "what has the keys",
        middle(|| computer.focused().map(|_| 1)),
    );
    let small = Capture::of(Target::MainDisplay).fit(1280, 800);
    let shot = |capture: &Capture| Ok(computer.screenshot(capture)?.png.len());
    row("a picture of the display", middle(|| shot(&small)));
    let windows = computer.windows(WindowScope::OnScreen).unwrap();
    let seen = |w: &&Window| w.layer == 0 && w.bounds.width > 400.0 && w.alpha > 0.0;
    for window in windows.iter().filter(seen).take(3) {
        let capture = Capture::of(Target::Window(window.id)).fit(1280, 800);
        let what = format!("a picture of a window of {}", window.app);
        row(&what, middle(|| shot(&capture)));
    }
    // An app says how long it takes for an element, whatever window it shows.
    let apps = computer.apps().unwrap().into_iter();
    let own = i32::try_from(std::process::id()).unwrap();
    for app in apps.filter(|app| app.regular && app.pid != own).take(16) {
        let root = ElementRef::app(app.pid);
        let read = |budget| Ok(computer.tree(&root, budget)?.nodes as usize);
        row(&app.name, middle(|| read(Budget::new(14, 300))));
        let bare = Budget::new(14, 300).bare();
        row("  without what each offers", middle(|| read(bare)));
        let Ok(tree) = computer.tree(&root, Budget::new(14, 300)) else {
            continue;
        };
        let deepest = tree.root.flatten().into_iter().map(|node| &node.element);
        if let Some(deepest) = deepest.max_by_key(|element| element.path.len()) {
            let target = deepest.reference(app.pid);
            let what = format!("  one element, {} down", deepest.path.len());
            let one = || Ok(computer.tree(&target, Budget::new(0, 1))?.nodes as usize);
            row(&what, middle(one));
        }
    }
}

#[test]
#[ignore = "hides this Mac's arrow for two seconds"]
fn the_arrow_hides_behind_another_app_and_comes_back() {
    let computer = desk_computer::os();
    computer.show_pointer(false).unwrap();
    std::thread::sleep(Duration::from_secs(2));
    computer.show_pointer(true).unwrap();
}

#[test]
#[ignore = "hides this Mac's arrow for a second, in a process it then kills"]
fn the_arrow_is_back_once_the_process_that_hid_it_is_killed() {
    // The test above, by a part of its name: it is under `macos::` in the suite.
    let hides = "the_arrow_hides_behind_another_app";
    let mut hiding = Command::new(std::env::current_exe().unwrap())
        .args(["--ignored", hides])
        .spawn()
        .unwrap();
    std::thread::sleep(Duration::from_secs(1));
    let ended = hiding.try_wait().unwrap();
    hiding.kill().unwrap();
    hiding.wait().unwrap();
    assert!(ended.is_none(), "it was killed while the arrow was hidden");
}

use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};

use desk_bridge::SystemNeed;
use desk_computer::Rect;
use desk_computer::screen::{Display, Window};

use super::*;
use crate::words::Language;

fn window(pid: i32, bundle: &str, bounds: Rect) -> Window {
    Window {
        id: 1,
        pid,
        app: bundle.to_owned(),
        bundle_id: Some(bundle.to_owned()),
        title: None,
        bounds,
        layer: 0,
        on_screen: true,
        alpha: 1.0,
    }
}

fn display(bounds: Rect, work: Rect, main: bool) -> Display {
    Display {
        id: 1,
        bounds,
        work,
        scale: 2.0,
        main,
        builtin: true,
    }
}

#[test]
fn the_pages_that_take_a_dragged_app_get_the_icon_to_drag() {
    assert_eq!(kind_of(SystemNeed::Accessibility), Some(Kind::Drag));
    assert_eq!(kind_of(SystemNeed::ScreenRecording), Some(Kind::Drag));
    for need in [
        SystemNeed::Microphone,
        SystemNeed::Speech,
        SystemNeed::Camera,
        SystemNeed::Calendar,
        SystemNeed::Reminders,
        SystemNeed::Contacts,
    ] {
        assert_eq!(kind_of(need), Some(Kind::TurnOn), "{need:?}");
    }
    assert_eq!(kind_of(SystemNeed::Automation), None);
    assert_eq!(kind_of(SystemNeed::Notifications), None);
}

#[test]
fn the_panel_names_the_permission_in_the_desks_language() {
    let english = look(Language::En, SystemNeed::ScreenRecording, Kind::Drag);
    assert_eq!(english.title, "Drag endue to the list above");
    assert!(english.body.contains("Screen Recording"), "{english:?}");
    assert!(english.on.contains("Screen Recording"), "{english:?}");
    let korean = look(Language::Ko, SystemNeed::Accessibility, Kind::Drag);
    assert_eq!(korean.title, "endue를 위 목록으로 끌어 놓으세요");
    assert!(korean.body.contains("손쉬운 사용"), "{korean:?}");
    let turn_on = look(Language::Ko, SystemNeed::Microphone, Kind::TurnOn);
    assert_eq!(turn_on.title, "위 목록에서 endue를 켜세요");
    for language in Language::ALL {
        for need in [SystemNeed::Accessibility, SystemNeed::Camera] {
            let kind = kind_of(need).unwrap();
            let look = look(language, need, kind);
            for text in [&look.title, &look.body, &look.on, &look.close] {
                assert!(
                    !text.starts_with("desk."),
                    "{language:?} reads an id: {text}"
                );
                assert!(!text.contains('{'), "{language:?} leaves a name: {text}");
            }
        }
    }
}

#[test]
fn the_desk_is_dragged_as_its_app_bundle() {
    let exe = Path::new("/Applications/endue Desk.app/Contents/MacOS/endue-desk");
    assert_eq!(
        bundle_of(exe),
        Some(PathBuf::from("/Applications/endue Desk.app"))
    );
    // A program outside a bundle (a test binary, `cargo run`) has nothing to drag.
    assert_eq!(bundle_of(Path::new("/repo/target/debug/endue-desk")), None);
    assert_eq!(
        bundle_of(Path::new("/x/Desk/Contents/MacOS/endue-desk")),
        None
    );
    assert_eq!(bundle_of(Path::new("endue-desk")), None);
}

#[test]
fn the_system_settings_window_is_found_and_whether_it_is_in_front() {
    let settings = Rect::new(100.0, 80.0, 700.0, 560.0);
    let own = 42;
    let desk = window(own, "ai.endue.desktop", Rect::new(0.0, 0.0, 1400.0, 900.0));
    let mail = window(7, "com.apple.mail", Rect::new(0.0, 0.0, 900.0, 700.0));
    let system = window(9, SYSTEM_SETTINGS, settings);
    // In front.
    let windows = [system.clone(), mail.clone()];
    assert_eq!(settings_window(&windows, own), (Some(settings), true));
    // The desk's own windows never count as in front of it.
    let windows = [desk.clone(), system.clone()];
    assert_eq!(settings_window(&windows, own), (Some(settings), true));
    // Behind another app's window.
    let windows = [mail.clone(), system.clone()];
    assert_eq!(settings_window(&windows, own), (Some(settings), false));
    // A menu or a panel above it is not a window in front.
    let mut menu = mail.clone();
    menu.layer = 101;
    let windows = [menu, system.clone()];
    assert_eq!(settings_window(&windows, own), (Some(settings), true));
    // Closed.
    assert_eq!(settings_window(&[mail], own), (None, false));
}

#[test]
fn the_panel_docks_under_the_window_or_inside_its_bottom_edge() {
    let work = Rect::new(0.0, 25.0, 1440.0, 850.0);
    let window = Rect::new(300.0, 100.0, 680.0, 500.0);
    let under = place(window, work);
    assert_eq!(under.y, 608.0, "under the window, with a gap");
    assert_eq!(under.height, HEIGHT);
    assert_eq!(under.width, 520.0, "no wider than it reads well");
    assert_eq!(under.x, 300.0 + (680.0 - 520.0) / 2.0, "centred under it");
    // A tall window leaves no room under it: the panel sits inside its bottom edge.
    let tall = Rect::new(300.0, 30.0, 680.0, 830.0);
    let inside = place(tall, work);
    assert_eq!(inside.y, 30.0 + 830.0 - HEIGHT - 16.0);
    // A narrow window near the screen's edge keeps the panel on the screen.
    let narrow = Rect::new(1300.0, 100.0, 300.0, 400.0);
    let kept = place(narrow, work);
    assert_eq!(kept.width, 340.0);
    assert_eq!(kept.x, 1440.0 - 340.0);
}

#[test]
fn the_work_area_is_the_one_of_the_display_under_the_window() {
    let main = display(
        Rect::new(0.0, 0.0, 1440.0, 900.0),
        Rect::new(0.0, 25.0, 1440.0, 800.0),
        true,
    );
    let side = display(
        Rect::new(1440.0, 0.0, 1920.0, 1080.0),
        Rect::new(1440.0, 0.0, 1920.0, 1080.0),
        false,
    );
    let displays = [main.clone(), side.clone()];
    let on_side = Rect::new(1600.0, 100.0, 600.0, 500.0);
    assert_eq!(work_of(&displays, on_side), Some(side.work));
    let off = Rect::new(-5000.0, 100.0, 600.0, 500.0);
    assert_eq!(work_of(&displays, off), Some(main.work));
    assert_eq!(work_of(&[], off), None);
}

#[test]
fn a_page_is_followed_until_it_is_on_closed_or_left() {
    let at = Instant::now();
    let frame = Rect::new(1.0, 2.0, 400.0, HEIGHT);
    let mut watch = Watch::new(at);
    assert_eq!(
        watch.step(at, Some((frame, true)), false),
        Step::Show { frame, front: true }
    );
    // The window out of sight for a moment: hidden, still followed.
    let later = at + Duration::from_secs(2);
    assert_eq!(watch.step(later, None, false), Step::Hide);
    // Out of sight for longer: the page was closed.
    assert_eq!(watch.step(later + GONE, None, false), Step::End);

    // Turned on: said for a moment, then gone.
    let mut watch = Watch::new(at);
    assert_eq!(watch.step(at, Some((frame, true)), true), Step::On);
    assert_eq!(watch.step(at + ON_FOR / 2, None, true), Step::On);
    assert_eq!(watch.step(at + ON_FOR, None, true), Step::End);

    // Left open with no answer: the panel leaves when her walk would.
    let mut watch = Watch::new(at);
    assert_eq!(
        watch.step(at + LONGEST, Some((frame, true)), false),
        Step::End
    );
}

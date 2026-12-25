//! What each of this Mac's readings is made of, in milliseconds (ADR 0980). Read only; by hand:
//! `cargo test --release -p desk-computer --lib -- --ignored made_of --nocapture`.

use std::collections::HashSet;
use std::time::Instant;

use objc2_core_graphics::{CGWindowListOption, kCGNullWindowID};

use super::capture::{kit, resolve, screenshot};
use super::{apps, image, screen, tcc};
use crate::screen::{Capture, Target, Window, WindowScope, encode_png};

/// Print the middle one of seven times `run` took, and how much it says it read.
fn row(what: &str, mut run: impl FnMut() -> usize) {
    let mut count = 0;
    let mut took: Vec<f64> = (0..7)
        .map(|_| {
            let from = Instant::now();
            count = run();
            from.elapsed().as_secs_f64() * 1000.0
        })
        .collect();
    took.sort_by(f64::total_cmp);
    println!("{what:<44} {:.2} ms, {count}", took[3]);
}

#[test]
#[ignore = "takes pictures of this Mac's display and one window, and prints how long each part takes"]
fn what_each_reading_is_made_of() {
    row("may it record the screen, asked now", || {
        usize::from(tcc::screen_recording_now())
    });
    row("the same by the last yes", || {
        usize::from(tcc::screen_recording())
    });
    row("may it use Accessibility", || {
        usize::from(tcc::accessibility(false))
    });
    let on_screen = CGWindowListOption::OptionOnScreenOnly;
    row("the window server's own list, on the screen", || {
        screen::listed(on_screen, kCGNullWindowID).unwrap().len()
    });
    row("the same of every window", || {
        let all = CGWindowListOption::OptionAll;
        screen::listed(all, kCGNullWindowID).unwrap().len()
    });
    let windows = screen::windows(WindowScope::OnScreen, false).unwrap();
    let seen = |w: &&Window| w.layer == 0 && w.bounds.width > 400.0 && w.alpha > 0.0;
    let window = windows.iter().find(seen).expect("a window is open");
    row("one window alone", || {
        let one = CGWindowListOption::OptionIncludingWindow;
        screen::listed(one, window.id).unwrap().len()
    });
    let pids: HashSet<i32> = windows.iter().map(|w| w.pid).collect();
    row("the bundle ids of the apps with windows", || {
        pids.iter()
            .filter(|&&pid| screen::bundle(pid).is_some())
            .count()
    });
    row("the whole reading, no permission asked", || {
        let read = screen::windows(WindowScope::OnScreen, true).unwrap();
        read.len()
    });
    row("the running apps", || apps::running().len());
    if !tcc::screen_recording() {
        println!("no pictures: this program may not record the screen");
        return;
    }
    for target in [Target::MainDisplay, Target::Window(window.id)] {
        println!("a picture of {target:?}");
        let capture = Capture::of(target).fit(1280, 800);
        row("  what it covers", || resolve(target).map_or(0, |_| 1));
        let (area, bounds, scale) = resolve(target).unwrap();
        let size = capture.pixels(bounds, scale).unwrap();
        row("  what can be pictured", || {
            // SAFETY: a getter of delivered content.
            unsafe { kit::list().unwrap().windows() }.len()
        });
        let listed = kit::list().unwrap();
        let filter = || kit::filter(&listed, area.of, None).unwrap();
        row("  its filter", || {
            let _made = filter();
            1
        });
        let one = |filter: &_| {
            let frame = kit::frame(filter, &area, bounds, size).unwrap();
            image::size(&frame).0 as usize
        };
        row("  one frame of a new filter", || one(&filter()));
        let filter = filter();
        row("  one frame of the same filter", || one(&filter));
        let frame = kit::frame(&filter, &area, bounds, size).unwrap();
        row("  its pixels", || {
            image::rgba(&frame, size.0, size.1).unwrap().len()
        });
        let pixels = image::rgba(&frame, size.0, size.1).unwrap();
        row("  its PNG", || {
            encode_png(size.0, size.1, &pixels).unwrap().len()
        });
        row("  all of it, as the desk asks for it", || {
            screenshot(&capture).unwrap().png.len()
        });
    }
}

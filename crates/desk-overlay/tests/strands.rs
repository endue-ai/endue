//! Her threads to windows outside the desk (ADR 0790): a rim just outside the window's frame, cut
//! where a window in front of it lies, and her dots only over open desktop, put on the display
//! that holds most of the window.

use desk_overlay::{
    BEAD, Display, Frame, Hue, Look, Marks, RIM, SPACING, Seen, Strand, Target, covers, drawn,
    find, nearest, plan,
};

fn strand(from: Option<(f64, f64)>, to: Frame, depth: usize) -> Strand {
    Strand {
        from,
        to,
        depth,
        hue: Hue::Gold,
        level: 0.5,
    }
}

fn displays() -> Vec<Display> {
    vec![
        Display {
            key: "main".to_owned(),
            frame: Frame::new(0.0, 0.0, 1440.0, 900.0),
            scale: 2.0,
        },
        Display {
            key: "side".to_owned(),
            frame: Frame::new(1440.0, 0.0, 1920.0, 1080.0),
            scale: 1.0,
        },
    ]
}

#[test]
fn the_rim_lies_three_points_outside_the_frame_and_shows_whole_with_nothing_in_front() {
    let window = Frame::new(400.0, 100.0, 600.0, 400.0);
    let d = drawn(&strand(None, window, 0), &[window]);
    assert_eq!(d.rim, window.grown(RIM));
    assert_eq!(d.pieces, None);
    assert!(d.dots.is_empty(), "no line without her point");
}

#[test]
fn a_window_in_front_cuts_the_rim_where_it_lies() {
    let window = Frame::new(400.0, 100.0, 600.0, 400.0);
    // A window in front of it covers its top left corner.
    let front = Frame::new(300.0, 50.0, 200.0, 150.0);
    let d = drawn(&strand(None, window, 1), &[front, window]);
    let pieces = d.pieces.expect("the rim in pieces");
    assert!(!pieces.is_empty());
    for piece in &pieces {
        assert_eq!(
            piece.overlap(&front),
            0.0,
            "{piece:?} lies under the window in front"
        );
    }
    // The bottom edge, which nothing covers, is there whole.
    let bottom = d.rim.bottom();
    assert!(
        pieces
            .iter()
            .any(|p| (p.centre().1 - bottom).abs() < 1.0 && p.width > 600.0)
    );
}

#[test]
fn a_window_behind_does_not_cut_the_rim() {
    let window = Frame::new(400.0, 100.0, 600.0, 400.0);
    let behind = Frame::new(300.0, 50.0, 200.0, 150.0);
    let d = drawn(&strand(None, window, 0), &[window, behind]);
    assert_eq!(d.pieces, None);
}

#[test]
fn her_dots_run_from_her_to_the_nearest_point_of_the_rim_spaced_as_on_the_desk() {
    let window = Frame::new(800.0, 200.0, 400.0, 300.0);
    let her = (100.0, 350.0);
    let d = drawn(&strand(Some(her), window, 0), &[window]);
    let to = nearest(&d.rim, her);
    assert_eq!(to, (797.0, 350.0));
    assert_eq!(d.dots.first(), Some(&to), "the first dot sits on the rim");
    for pair in d.dots.windows(2) {
        let gap = (pair[1].0 - pair[0].0).hypot(pair[1].1 - pair[0].1);
        assert!((gap - SPACING).abs() < 1e-6, "{gap}");
    }
    assert!(d.dots.iter().all(|&(_, y)| (y - 350.0).abs() < 1e-6));
}

#[test]
fn her_dots_keep_off_every_window_the_desks_own_included() {
    let window = Frame::new(800.0, 200.0, 400.0, 300.0);
    // The desk's window, where she is, and another app's window across the way.
    let desk = Frame::new(0.0, 0.0, 300.0, 900.0);
    let across = Frame::new(450.0, 300.0, 150.0, 150.0);
    let her = (150.0, 350.0);
    let d = drawn(&strand(Some(her), window, 2), &[desk, across, window]);
    assert!(!d.dots.is_empty());
    for dot in &d.dots {
        for f in [&desk, &across, &window] {
            assert!(!f.grown(BEAD / 2.0).holds(*dot), "{dot:?} lies on {f:?}");
        }
    }
    assert!(d.dots.iter().any(|&(x, _)| x > 300.0 && x < 450.0));
    assert!(d.dots.iter().any(|&(x, _)| x > 600.0 && x < 800.0));
}

#[test]
fn a_failed_thread_has_a_gap_in_its_middle() {
    let window = Frame::new(800.0, 200.0, 400.0, 300.0);
    let her = (100.0, 350.0);
    let whole = drawn(&strand(Some(her), window, 0), &[window]);
    let red = Strand {
        hue: Hue::Red,
        ..strand(Some(her), window, 0)
    };
    let cut = drawn(&red, &[window]);
    assert!(cut.dots.len() < whole.dots.len());
    let middle = (her.0 + 797.0) / 2.0;
    assert!(cut.dots.iter().all(|&(x, _)| (x - middle).abs() > 20.0));
}

#[test]
fn no_line_while_she_is_inside_the_rim() {
    let window = Frame::new(800.0, 200.0, 400.0, 300.0);
    let d = drawn(&strand(Some((900.0, 300.0)), window, 0), &[window]);
    assert!(d.dots.is_empty());
}

#[test]
fn a_strand_goes_to_the_display_that_holds_most_of_its_window_in_its_points() {
    let window = Frame::new(1500.0, 100.0, 600.0, 400.0);
    let marks = Marks {
        strands: vec![strand(Some((700.0, 300.0)), window, 0)],
        covers: vec![window],
        ..Marks::default()
    };
    let plans = plan(&marks, &displays());
    assert_eq!(plans.len(), 1);
    assert_eq!(plans[0].display, 1);
    let strung = &plans[0].strands[0];
    assert_eq!(strung.rim, Frame::new(57.0, 97.0, 606.0, 406.0));
    assert!(!strung.dots.is_empty());
    // Only the dots on that display: none left of its edge.
    assert!(strung.dots.iter().all(|d| d.centre().0 >= 0.0));
}

#[test]
fn nothing_is_planned_for_a_window_off_every_display() {
    let window = Frame::new(-5000.0, -5000.0, 100.0, 100.0);
    let marks = Marks {
        strands: vec![strand(Some((100.0, 100.0)), window, 0)],
        ..Marks::default()
    };
    assert!(plan(&marks, &displays()).is_empty());
}

#[test]
fn the_threads_take_the_desks_colours_from_the_theme() {
    let tokens = [
        ("eris", "#e8c98a"),
        ("info", "#3b82f6"),
        ("textMuted", "#94a3b8"),
        ("warning", "#f59e0b"),
        ("danger", "#ef4444"),
    ]
    .into_iter()
    .map(|(k, v)| (k.to_owned(), v.to_owned()))
    .collect();
    let look = Look::from_tokens(&tokens);
    assert_eq!(
        look.thread(Hue::Blue),
        desk_compositor::Color::hex(0x3b82f6)
    );
    assert_eq!(look.thread(Hue::Red), desk_compositor::Color::hex(0xef4444));
    assert_eq!(Hue::named("amber"), Hue::Amber);
    assert_eq!(Hue::named("anything"), Hue::Gold);
}

fn seen(id: u32, frame: Frame, layer: i32, ours: bool, app: &str, bundle: Option<&str>) -> Seen {
    Seen {
        id,
        frame,
        layer,
        ours,
        app: app.to_owned(),
        bundle: bundle.map(str::to_owned),
    }
}

/// The screen as the OS lists it, front to back: the menu bar, her overlay over the main display,
/// a small palette, Mail, a window popped out of the desk, Safari, the desk, the desktop.
fn screen() -> Vec<Seen> {
    vec![
        seen(
            1,
            Frame::new(0.0, 0.0, 1440.0, 24.0),
            24,
            false,
            "Window Server",
            None,
        ),
        seen(
            2,
            Frame::new(0.0, 0.0, 1440.0, 900.0),
            25,
            true,
            "endue",
            None,
        ),
        seen(
            3,
            Frame::new(600.0, 300.0, 40.0, 30.0),
            0,
            false,
            "Mail",
            Some("com.apple.mail"),
        ),
        seen(
            4,
            Frame::new(500.0, 200.0, 700.0, 500.0),
            0,
            false,
            "Mail",
            Some("com.apple.mail"),
        ),
        seen(
            5,
            Frame::new(100.0, 120.0, 400.0, 300.0),
            0,
            true,
            "endue",
            None,
        ),
        seen(
            6,
            Frame::new(50.0, 50.0, 900.0, 700.0),
            0,
            false,
            "Safari",
            Some("com.apple.Safari"),
        ),
        seen(
            7,
            Frame::new(0.0, 24.0, 1440.0, 876.0),
            0,
            true,
            "endue",
            None,
        ),
        seen(
            8,
            Frame::new(0.0, 0.0, 1440.0, 900.0),
            -2147483624,
            false,
            "Finder",
            None,
        ),
    ]
}

#[test]
fn what_covers_the_screen_leaves_out_her_own_overlays_and_the_desktop() {
    let covers = covers(&screen(), &displays());
    assert_eq!(covers, vec![0, 2, 3, 4, 5, 6]);
}

#[test]
fn an_app_is_found_by_its_front_window_of_some_size_by_name_or_bundle_id() {
    let seen = screen();
    let covers = covers(&seen, &displays());
    let mail = Target::App {
        app: Some("com.apple.mail".to_owned()),
        window: None,
    };
    assert_eq!(find(&mail, &seen, &covers), Some((seen[3].frame, 2)));
    let safari = Target::App {
        app: Some("safari".to_owned()),
        window: None,
    };
    assert_eq!(find(&safari, &seen, &covers), Some((seen[5].frame, 4)));
    let by_number = Target::App {
        app: None,
        window: Some(6),
    };
    assert_eq!(find(&by_number, &seen, &covers), Some((seen[5].frame, 4)));
    let gone = Target::App {
        app: Some("Notes".to_owned()),
        window: None,
    };
    assert_eq!(find(&gone, &seen, &covers), None);
}

#[test]
fn a_window_popped_out_of_the_desk_is_found_where_the_desk_put_it() {
    let seen = screen();
    let covers = covers(&seen, &displays());
    let out = Target::Ours(Frame::new(101.0, 119.0, 400.0, 301.0));
    assert_eq!(find(&out, &seen, &covers), Some((seen[4].frame, 3)));
    let elsewhere = Target::Ours(Frame::new(900.0, 119.0, 400.0, 301.0));
    assert_eq!(find(&elsewhere, &seen, &covers), None);
}

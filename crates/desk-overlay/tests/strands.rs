//! Her threads to windows outside the desk (ADR 0790): a rim just outside the window's frame, cut
//! where a window in front of it lies, and her dots only over open desktop. How the displays share
//! them: `tests/displays.rs`.

use desk_overlay::{
    BEAD, BEND, Display, Frame, Hue, Look, Marks, RIM, SPACING, Seen, Strand, Target, WIDE_GLOW,
    covers, drawn, find, foot, nearest, plan,
};

fn strand(from: Option<(f64, f64)>, to: Frame, depth: usize) -> Strand {
    Strand {
        from,
        to,
        depth,
        hue: Hue::Gold,
        level: 0.5,
        regions: Vec::new(),
        ..Strand::default()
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

/// A thread from her island at the top of the main display to `to`.
fn hung(to: Frame, depth: usize) -> Strand {
    let island = Frame::new(520.0, 0.0, 400.0, 96.0);
    Strand {
        bend: BEND,
        rich: true,
        ..strand(Some(foot(&island, &to)), to, depth)
    }
}

#[test]
fn a_line_from_her_island_leaves_it_toward_the_window_and_ends_on_the_windows_side_clear_of_its_corners()
 {
    let island = Frame::new(520.0, 0.0, 400.0, 96.0);
    let right = Frame::new(1000.0, 300.0, 400.0, 400.0);
    assert_eq!(foot(&island, &right), (880.0, 48.0), "at its side");
    let left = Frame::new(20.0, 300.0, 300.0, 200.0);
    assert_eq!(foot(&island, &left), (560.0, 48.0));
    let below = Frame::new(600.0, 300.0, 200.0, 200.0);
    assert_eq!(foot(&island, &below), (700.0, 96.0), "right above it");

    for window in [right, below, left] {
        let d = drawn(&hung(window, 0), &[island, window]);
        let end = d.flow.last().expect("a line").0;
        assert_eq!(end.1, d.rim.y, "on its top side");
        let from_corner = (end.0 - d.rim.x).min(d.rim.right() - end.0);
        assert!(from_corner >= d.rim.width * 0.34, "{end:?}");
        assert!(!d.dots.is_empty());
        assert!(!d.dots.iter().any(|p| window.holds(*p) || island.holds(*p)));
    }
}

#[test]
fn she_inside_the_window_has_no_line() {
    let window = Frame::new(0.0, 0.0, 1440.0, 900.0);
    let d = drawn(&hung(window, 0), &[window]);
    assert!(d.dots.is_empty() && d.flow.is_empty());
}

#[test]
fn a_light_on_the_line_shows_only_clear_of_every_window() {
    let window = Frame::new(1000.0, 400.0, 400.0, 300.0);
    let front = Frame::new(900.0, 180.0, 120.0, 60.0);
    let d = drawn(&hung(window, 1), &[front, window]);
    assert!(d.flow.iter().any(|(_, shows)| *shows));
    assert!(d.flow.iter().any(|(_, shows)| !*shows));
    for (at, shows) in &d.flow {
        let clear = ![window, front].iter().any(|f| f.grown(9.0).holds(*at));
        assert_eq!(*shows, clear, "{at:?}");
    }
}

#[test]
fn a_rims_glow_stops_short_of_a_window_in_front_beside_it() {
    let window = Frame::new(400.0, 300.0, 400.0, 300.0);
    let glow = |front: &[Frame]| {
        let mut covers = front.to_vec();
        covers.push(window);
        drawn(&hung(window, front.len()), &covers).glow
    };
    assert_eq!(glow(&[]), WIDE_GLOW);
    // Its rim ends at 801.5; the call beside it starts at 813.5.
    assert_eq!(glow(&[Frame::new(813.5, 300.0, 300.0, 300.0)]), 12.0);
    assert_eq!(glow(&[Frame::new(900.0, 300.0, 300.0, 300.0)]), WIDE_GLOW);
    assert_eq!(glow(&[Frame::new(500.0, 200.0, 100.0, 96.5)]), 2.0, "above");
    assert_eq!(
        glow(&[Frame::new(700.0, 400.0, 300.0, 100.0)]),
        0.0,
        "over it"
    );
}

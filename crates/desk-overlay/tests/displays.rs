//! Her threads outside the desk across displays (ADR 0790, W-15): each display's own window draws
//! the dots it holds and the part of the rim on it, cut at its edges; a display with nothing of
//! them draws nothing.

use desk_overlay::{Display, Frame, Hue, Marks, Strand, plan};

fn display(key: &str, frame: Frame) -> Display {
    Display {
        key: key.to_owned(),
        frame,
        scale: 2.0,
    }
}

/// The main display, one to its right, and one above it that her threads never reach.
fn displays() -> Vec<Display> {
    vec![
        display("main", Frame::new(0.0, 0.0, 1440.0, 900.0)),
        display("side", Frame::new(1440.0, 0.0, 1920.0, 1080.0)),
        display("top", Frame::new(0.0, -1080.0, 1920.0, 1080.0)),
    ]
}

fn marks(from: (f64, f64), to: Frame) -> Marks {
    Marks {
        strands: vec![Strand {
            from: Some(from),
            to,
            depth: 0,
            hue: Hue::Blue,
            level: 0.5,
            regions: Vec::new(),
            ..Strand::default()
        }],
        covers: vec![to],
        ..Marks::default()
    }
}

#[test]
fn a_line_across_two_displays_is_drawn_on_each_every_dot_on_the_display_that_holds_it() {
    let window = Frame::new(1500.0, 100.0, 600.0, 400.0);
    let plans = plan(&marks((700.0, 300.0), window), &displays());
    assert_eq!(plans.iter().map(|p| p.display).collect::<Vec<_>>(), [0, 1]);
    let (main, side) = (&plans[0].strands[0], &plans[1].strands[0]);
    // The window lies wholly on the side display: its rim is drawn whole there, and none of it on
    // the main display, which draws only the dots it holds.
    assert_eq!(side.rim, Frame::new(57.0, 97.0, 606.0, 406.0));
    assert_eq!(side.pieces, None);
    assert_eq!(main.pieces, Some(Vec::new()));
    assert!(!main.dots.is_empty() && !side.dots.is_empty());
    let inside = |dots: &[Frame], width: f64| {
        dots.iter()
            .all(|d| (0.0..width).contains(&d.centre().0) && (d.centre().1 - 300.0).abs() < 1.0)
    };
    assert!(inside(&main.dots, 1440.0), "the main display's own dots");
    assert!(inside(&side.dots, 1920.0), "the side display's own dots");
    // Every dot is drawn once: as many as the line has, 7 points apart.
    let all = main.dots.len() + side.dots.len();
    // (1497 - 700) / 7 is 113.9: the dots next to the rim keep off the window.
    assert!((110..=114).contains(&all), "{all} dots");
    assert_eq!((main.hue, side.hue), (Hue::Blue, Hue::Blue));
}

#[test]
fn a_rim_round_a_window_over_two_displays_is_drawn_on_both_cut_at_the_seam() {
    // Half on each: from x 1240 to 1640.
    let window = Frame::new(1240.0, 200.0, 400.0, 300.0);
    let plans = plan(&marks((300.0, 800.0), window), &displays());
    assert_eq!(plans.iter().map(|p| p.display).collect::<Vec<_>>(), [0, 1]);
    let main = plans[0].strands[0].pieces.clone().expect("cut at the seam");
    let side = plans[1].strands[0].pieces.clone().expect("cut at the seam");
    // Each display draws the top and bottom up to its edge, and its own side of the frame.
    assert_eq!(main.len(), 3);
    assert_eq!(side.len(), 3);
    assert!(main.iter().all(|f| f.right() <= 1440.0 + 1e-9));
    assert!(side.iter().all(|f| f.x >= 0.0));
    let top_main = main
        .iter()
        .find(|f| f.height < 2.0 && f.y < 200.0)
        .expect("its top");
    let top_side = side
        .iter()
        .find(|f| f.height < 2.0 && f.y < 200.0)
        .expect("its top");
    // Together the two tops run the rim's whole width, meeting at the seam.
    assert!((top_main.right() - 1440.0).abs() < 1e-9);
    assert!((top_side.x - 0.0).abs() < 1e-9);
    let width = top_main.width + top_side.width;
    assert!((width - (400.0 + 2.0 * 3.0 + 1.5)).abs() < 1e-9, "{width}");
}

#[test]
fn a_display_with_nothing_of_them_draws_nothing() {
    let window = Frame::new(1500.0, 100.0, 600.0, 400.0);
    let plans = plan(&marks((1460.0, 600.0), window), &displays());
    // Her point and the window both lie on the side display: the others draw nothing.
    assert_eq!(plans.iter().map(|p| p.display).collect::<Vec<_>>(), [1]);
    assert!(plan(&Marks::default(), &displays()).is_empty());
}

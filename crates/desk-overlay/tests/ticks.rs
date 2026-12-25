//! Where in another app's window her work lies (ADR 0792): ticks in the window's margin, seven
//! points out on the side that faces her, beside each region of her latest answer; a dot beside
//! each she read before; none where another window lies in that margin; and each drawn by the
//! display that holds it.

use desk_overlay::{
    Display, Frame, Hue, LEAST, MARGIN, Marks, Region, SPOT, Strand, TICK, drawn, plan, ticks,
};

const WINDOW: Frame = Frame::new(400.0, 100.0, 600.0, 400.0);

fn region(y: f64, height: f64, write: bool, now: bool) -> Region {
    Region {
        frame: Frame::new(20.0, y, 200.0, height),
        write,
        now,
    }
}

#[test]
fn a_tick_stands_beside_each_region_on_the_side_that_faces_her() {
    let regions = [
        region(40.0, 24.0, true, true),
        region(200.0, 30.0, false, true),
    ];
    let left = ticks(&WINDOW, Some((100.0, 300.0)), &regions, &[]);
    assert_eq!(left.len(), 2);
    for (tick, r) in left.iter().zip(&regions) {
        assert_eq!(
            tick.frame.x + TICK / 2.0,
            WINDOW.x - MARGIN,
            "seven points out"
        );
        assert_eq!(
            tick.frame.y,
            WINDOW.y + r.frame.y,
            "spans the region's height"
        );
        assert_eq!(tick.frame.height, r.frame.height);
        assert_eq!((tick.write, tick.now), (r.write, true));
    }
    // Her on the right, or not on the screen: the right side.
    let right = ticks(&WINDOW, Some((1400.0, 300.0)), &regions, &[]);
    assert_eq!(right[0].frame.x + TICK / 2.0, WINDOW.right() + MARGIN);
    let alone = ticks(&WINDOW, None, &regions, &[]);
    assert_eq!(alone[0].frame.x, right[0].frame.x);
}

#[test]
fn a_tick_is_cut_to_the_window_and_never_shorter_than_six_points() {
    let thin = ticks(&WINDOW, None, &[region(100.0, 2.0, false, true)], &[]);
    assert_eq!(thin[0].frame.height, LEAST);
    assert_eq!(
        thin[0].frame.y + LEAST / 2.0,
        WINDOW.y + 101.0,
        "round its middle"
    );
    let over = ticks(&WINDOW, None, &[region(380.0, 60.0, true, true)], &[]);
    assert_eq!(
        over[0].frame.bottom(),
        WINDOW.bottom(),
        "cut at the window's bottom"
    );
    let off = ticks(&WINDOW, None, &[region(420.0, 20.0, true, true)], &[]);
    assert!(off.is_empty(), "a region off the window has no tick");
}

#[test]
fn an_earlier_read_is_a_dot_and_another_window_in_the_margin_takes_the_mark_away() {
    let regions = [
        region(40.0, 24.0, false, false),
        region(200.0, 30.0, true, true),
    ];
    let marks = ticks(&WINDOW, None, &regions, &[]);
    assert_eq!(marks[0].frame.width, SPOT);
    assert_eq!(marks[0].frame.height, SPOT);
    assert!(!marks[0].now);
    // A window lying in the right margin beside the second region only.
    let beside = Frame::new(WINDOW.right() + 2.0, 280.0, 300.0, 100.0);
    let kept = ticks(&WINDOW, None, &regions, &[beside]);
    assert_eq!(kept.len(), 1);
    assert!(!kept[0].now);
}

#[test]
fn a_strand_carries_its_ticks_and_the_display_that_holds_each_draws_it() {
    let strand = Strand {
        from: Some((100.0, 300.0)),
        to: WINDOW,
        depth: 0,
        hue: Hue::Gold,
        level: 0.5,
        regions: vec![region(40.0, 24.0, true, true)],
        ..Strand::default()
    };
    // The window itself is no other window: its own frame among the covers takes nothing away.
    let d = drawn(&strand, &[WINDOW]);
    assert_eq!(d.ticks.len(), 1);
    let marks = Marks {
        strands: vec![strand],
        covers: vec![WINDOW],
        ..Marks::default()
    };
    let displays = [
        Display {
            key: "left".to_owned(),
            frame: Frame::new(0.0, 0.0, 395.0, 900.0),
            scale: 2.0,
        },
        Display {
            key: "right".to_owned(),
            frame: Frame::new(395.0, 0.0, 1440.0, 900.0),
            scale: 2.0,
        },
    ];
    let plans = plan(&marks, &displays);
    let ticked: Vec<(usize, usize)> = (plans.iter())
        .map(|p| (p.display, p.strands.iter().map(|s| s.ticks.len()).sum()))
        .collect();
    // The tick at x 393 lies on the left display, in its own points.
    assert!(ticked.contains(&(0, 1)), "{ticked:?}");
    assert!(!ticked.contains(&(1, 1)), "{ticked:?}");
    let left = plans
        .iter()
        .find(|p| p.display == 0)
        .expect("the left display draws");
    let tick = left.strands[0].ticks[0];
    assert_eq!(tick.frame.x + TICK / 2.0, WINDOW.x - MARGIN);
}

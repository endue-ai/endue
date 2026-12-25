//! What the pointer can always take again (#159 findings 4, 7 and 10): a window's title bar within
//! reach after a drop, a resize by its top edge and the move commands, clear of the dock; and a
//! snapped window resized by a grip in the mode it had before it snapped.

use desk_wm::host::TITLE_END;
use desk_wm::interact::{Grip, Kind, Op};
use desk_wm::{Fill, GRAB, Rect, snap_rect};

use super::support::*;

/// The dock on a 1440 × 900 app, as the page lays it out at the bottom edge.
const DOCK: Rect = Rect::new(13.0, 801.0, 1414.0, 58.0);
/// A title bar's top to its bottom line.
const BAR: f64 = 37.0;

/// Whether a window drawn at `r` has its title bar where the pointer can take it.
fn reachable(r: Rect) -> bool {
    let stretch = r.w - TITLE_END - 1.0;
    r.y >= 0.0 && r.y + BAR <= H && r.x + stretch >= GRAB.min(stretch) && r.x <= W - GRAB
}

mod a_drop {
    use super::*;

    #[test]
    fn with_the_title_bar_under_the_dock_puts_it_above_the_dock() {
        let desk = windows(1);
        let mut wm = wm_of(&desk);
        wm.set_edge_bars(vec![DOCK]);
        let win = rect_of(&wm, "window-1");
        let from = title_of(win);
        // Dropped with the pointer on the dock's tiles, its title bar under them.
        let to = pt(from.x, 826.0);
        drag(&mut wm, moving("window-1"), from, to);
        let dropped = rect_of(&wm, "window-1");
        assert_eq!(dropped.y + BAR, DOCK.y, "{dropped:?}");
        assert_eq!(dropped.x, win.x);
        let p = wm.desk().window("window-1").unwrap();
        assert_eq!((p.fill, p.floating), (None, None));
    }

    #[test]
    fn from_inside_each_edge_band_to_far_outside_the_app_leaves_the_title_bar_in_reach() {
        // A window grabbed in an edge's snap band aims at no snap (ADR 0128's intent rule).
        let cases = [
            (
                Rect::new(400.0, -15.0, 480.0, 320.0),
                pt(480.0, 5.0),
                pt(480.0, -600.0),
            ),
            (
                Rect::new(-300.0, 300.0, 480.0, 320.0),
                pt(10.0, 320.0),
                pt(-800.0, 320.0),
            ),
            (
                Rect::new(1300.0, 300.0, 480.0, 320.0),
                pt(1430.0, 320.0),
                pt(2100.0, 320.0),
            ),
            (
                Rect::new(500.0, 870.0, 480.0, 320.0),
                pt(600.0, 890.0),
                pt(600.0, 1500.0),
            ),
        ];
        for (at, from, to) in cases {
            let mut desk = windows(1);
            desk.place("window-1", at);
            let mut wm = wm_of(&desk);
            drag(&mut wm, moving("window-1"), from, to);
            let dropped = rect_of(&wm, "window-1");
            assert!(reachable(dropped), "{to:?}: {dropped:?}");
            assert_eq!(wm.desk().window("window-1").unwrap().fill, None);
        }
    }

    #[test]
    fn glides_back_into_reach_from_where_it_was_let_go() {
        let mut desk = windows(1);
        desk.place("window-1", Rect::new(400.0, -15.0, 480.0, 320.0));
        let mut wm = wm_over(&desk, desk_wm::interact::Motion::default());
        // Grabbed in the top band, so it aims at no snap, and let go far above the app.
        let (from, to) = (pt(480.0, 5.0), pt(480.0, -300.0));
        hold(&mut wm, moving("window-1"), from, to, 8);
        wm.released(to, 1000.0);
        let start = wm.frame(1000.0).drawn["window-1"];
        assert_eq!(start.y, -15.0 + to.y - from.y);
        assert!(wm.frame(3000.0).drawn.is_empty());
        let p = wm.desk().window("window-1").unwrap();
        assert_eq!((p.y, p.fill), (0.0, None));
    }

    #[test]
    fn of_a_resize_leaves_the_window_where_its_edges_are() {
        let mut desk = windows(1);
        desk.place("window-1", Rect::new(300.0, 810.0, 480.0, 320.0));
        let mut wm = wm_of(&desk);
        wm.set_edge_bars(vec![DOCK]);
        let grip = Kind::Resize {
            window: "window-1".into(),
            grip: Grip::E,
        };
        drag(&mut wm, grip, pt(776.0, 900.0), pt(876.0, 900.0));
        assert_eq!(
            rect_of(&wm, "window-1"),
            Rect::new(300.0, 810.0, 580.0, 320.0)
        );
    }
}

mod a_resize_by_the_top_edge {
    use super::*;

    #[test]
    fn stops_with_the_title_bar_in_the_app_and_the_bottom_where_it_was() {
        // A window at the app's top, its top grip pressed 5 px from the edge and taken far up.
        let mut desk = windows(1);
        desk.place("window-1", Rect::new(168.0, 0.0, 402.0, 305.0));
        let mut wm = wm_of(&desk);
        let grip = Kind::Resize {
            window: "window-1".into(),
            grip: Grip::N,
        };
        drag(&mut wm, grip, pt(270.0, 4.0), pt(270.0, -600.0));
        assert_eq!(
            rect_of(&wm, "window-1"),
            Rect::new(168.0, 0.0, 402.0, 305.0)
        );
        // Down onto the dock, the window's bottom below it: the title bar stays above the dock.
        let mut desk = windows(1);
        desk.place("window-1", Rect::new(168.0, 500.0, 402.0, 600.0));
        let mut wm = wm_of(&desk);
        wm.set_edge_bars(vec![DOCK]);
        let grip = Kind::Resize {
            window: "window-1".into(),
            grip: Grip::Nw,
        };
        drag(&mut wm, grip, pt(176.0, 508.0), pt(176.0, 830.0));
        let r = rect_of(&wm, "window-1");
        assert_eq!((r.y + BAR, r.bottom()), (DOCK.y, 1100.0));
    }
}

mod the_move_commands {
    use super::*;

    #[test]
    fn thirty_steps_up_or_left_stop_with_the_title_bar_in_the_app() {
        for (dx, dy) in [(0.0, -32.0), (-32.0, 0.0), (32.0, 0.0), (0.0, 32.0)] {
            let desk = windows(1);
            let mut wm = wm_of(&desk);
            wm.set_edge_bars(vec![DOCK]);
            for _ in 0..30 {
                wm.run(&Op::Move { dx, dy }, None);
            }
            let r = rect_of(&wm, "window-1");
            assert!(reachable(r), "({dx}, {dy}): {r:?}");
            if dy > 0.0 {
                assert_eq!(r.y + BAR, DOCK.y, "down to the dock, not under it");
            }
        }
    }
}

mod leaving_a_snap_by_a_grip {
    use super::*;

    #[test]
    fn a_snapped_window_resized_is_back_in_its_own_mode_at_its_new_size() {
        let desk = windows(1);
        let mut wm = wm_of(&desk);
        wm.run(&Op::Snap { fill: Fill::Left }, None);
        let half = snap_rect(Fill::Left, W, H, true);
        assert_eq!(rect_of(&wm, "window-1"), half);
        let edge = Kind::Resize {
            window: "window-1".into(),
            grip: Grip::E,
        };
        let from = pt(half.right() - 3.0, 450.0);
        drag(&mut wm, edge, from, pt(from.x - 131.0, 450.0));
        let p = wm.desk().window("window-1").unwrap();
        assert_eq!((p.fill, p.restore, p.floating), (None, None, None));
        assert_eq!(
            rect_of(&wm, "window-1"),
            Rect {
                w: half.w - 131.0,
                ..half
            }
        );
        // On the canvas again: a drag by its title takes it down too.
        let r = rect_of(&wm, "window-1");
        drag(
            &mut wm,
            moving("window-1"),
            title_of(r),
            pt(r.x + 250.0, 300.0),
        );
        assert_eq!(rect_of(&wm, "window-1").y, 300.0 - 20.0);
    }

    #[test]
    fn a_floating_window_snapped_and_resized_floats_still() {
        let mut desk = windows(1);
        desk.toggle_floating("window-1", W, H);
        let mut wm = wm_of(&desk);
        wm.run(&Op::Snap { fill: Fill::Right }, None);
        let half = snap_rect(Fill::Right, W, H, true);
        let edge = Kind::Resize {
            window: "window-1".into(),
            grip: Grip::W,
        };
        let from = pt(half.x + 3.0, 450.0);
        drag(&mut wm, edge, from, pt(from.x + 100.0, 450.0));
        let p = wm.desk().window("window-1").unwrap();
        assert_eq!((p.fill, p.floating), (None, Some(true)));
    }
}

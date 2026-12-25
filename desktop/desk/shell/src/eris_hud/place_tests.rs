//! Tests for where Eris's island hangs and where she is drawn in it.

use super::{holds, hung, seen_from, within};

#[test]
fn it_hangs_from_the_top_centre_of_the_display_whatever_its_width() {
    // At rest and come down, on a display at the desktop's origin: the same middle, the same top.
    assert_eq!(hung((0.0, 0.0), 1920.0, 300.0), (810.0, 0.0));
    assert_eq!(hung((0.0, 0.0), 1920.0, 540.0), (690.0, 0.0));
    // A main display that is not at the origin, and one to the left of it.
    assert_eq!(hung((1920.0, -200.0), 2560.0, 300.0), (3050.0, -200.0));
    assert_eq!(hung((-1440.0, 0.0), 1440.0, 300.0), (-870.0, 0.0));
}

#[test]
fn it_lands_on_whole_points_and_overhangs_a_display_narrower_than_itself() {
    // An odd width leaves half a point: the island stands on a whole one.
    assert_eq!(hung((0.0, 0.0), 1365.0, 300.0), (533.0, 0.0));
    assert_eq!(hung((0.0, 0.0), 1512.0, 301.0), (606.0, 0.0));
    // Wider than the display: centred still, half of the rest off each side.
    assert_eq!(hung((0.0, 0.0), 480.0, 540.0), (-30.0, 0.0));
    // As wide as the display, and a display of no width at all.
    assert_eq!(hung((0.0, 0.0), 540.0, 540.0), (0.0, 0.0));
    assert_eq!(hung((10.0, 5.0), 0.0, 300.0), (-140.0, 5.0));
}

#[test]
fn she_is_where_the_page_drew_her_held_inside_the_island() {
    let rest = (300.0, 32.0);
    assert_eq!(within(Some((28.0, 16.0)), rest), (28.0, 16.0));
    // The island's own corners are still inside it.
    assert_eq!(within(Some((0.0, 0.0)), rest), (0.0, 0.0));
    assert_eq!(within(Some((300.0, 32.0)), rest), (300.0, 32.0));
    // A page that is wrong about itself cannot put her outside the island.
    assert_eq!(within(Some((-40.0, 900.0)), rest), (0.0, 32.0));
    assert_eq!(within(Some((1e12, -1e12)), rest), (300.0, 0.0));
}

#[test]
fn without_a_place_from_the_page_she_is_in_the_islands_middle() {
    assert_eq!(within(None, (300.0, 32.0)), (150.0, 16.0));
    assert_eq!(within(None, (540.0, 86.0)), (270.0, 43.0));
    // Numbers that are none: the middle too, never a NaN handed on to the desk.
    assert_eq!(within(Some((f64::NAN, 4.0)), (300.0, 32.0)), (150.0, 16.0));
    assert_eq!(
        within(Some((4.0, f64::INFINITY)), (300.0, 32.0)),
        (150.0, 16.0)
    );
    // An island with no size yet.
    assert_eq!(within(Some((12.0, 12.0)), (0.0, 0.0)), (0.0, 0.0));
    assert_eq!(within(Some((12.0, 12.0)), (-5.0, -5.0)), (0.0, 0.0));
}

#[test]
fn the_desks_page_sees_her_from_its_own_top_left() {
    // The island hangs at (810, 0); she is drawn 28 across and 16 down in it.
    let drawn = (28.0, 16.0);
    // The desk's page starts at (200, 120) on the same display.
    assert_eq!(
        seen_from((200.0, 120.0), (810.0, 0.0), drawn),
        (638.0, -104.0)
    );
    // A desk on a display to the left of the island's: she is far to its right.
    let far = seen_from((-1440.0, 60.0), (810.0, 0.0), drawn);
    assert_eq!(far, (2278.0, -44.0));
    // A desk whose page starts where the island does: she is where the page drew her.
    assert_eq!(seen_from((810.0, 0.0), (810.0, 0.0), drawn), drawn);
}

#[test]
fn a_point_of_the_display_is_one_point_for_the_desk_whatever_the_islands_width() {
    // 28 points into an island 300 wide and 148 points into one 540 wide are one point of the
    // display, since both hang from the same middle: the desk's page hears the same place.
    let across = 1920.0;
    let rest = hung((0.0, 0.0), across, 300.0);
    let down = hung((0.0, 0.0), across, 540.0);
    let page = (0.0, 0.0);
    let at_rest = seen_from(page, rest, within(Some((28.0, 16.0)), (300.0, 32.0)));
    let come_down = seen_from(page, down, within(Some((148.0, 16.0)), (540.0, 86.0)));
    assert_eq!(at_rest, come_down);
}

#[test]
fn the_pointer_is_on_the_island_from_its_top_left_edge_to_just_before_its_far_ones() {
    // At rest on a 1920 wide display: from (810, 0), 300 by 32.
    let (at, size) = ((810.0, 0.0), (300.0, 32.0));
    assert!(holds(at, size, (960.0, 16.0)));
    // The display's top edge, where the pointer stops, and the island's left edge are on it.
    assert!(holds(at, size, (810.0, 0.0)));
    assert!(holds(at, size, (1109.9, 31.9)));
    // One point past its right and its lower edge is the app behind.
    assert!(!holds(at, size, (1110.0, 16.0)));
    assert!(!holds(at, size, (960.0, 32.0)));
    assert!(!holds(at, size, (809.9, 16.0)));
    // Above the display it hangs from: another display's.
    assert!(!holds(at, size, (960.0, -0.5)));
}

#[test]
fn come_down_it_holds_the_pointer_where_at_rest_it_did_not() {
    let point = (720.0, 80.0);
    assert!(!holds(
        hung((0.0, 0.0), 1920.0, 300.0),
        (300.0, 32.0),
        point
    ));
    assert!(holds(
        hung((0.0, 0.0), 1920.0, 540.0),
        (540.0, 118.0),
        point
    ));
    // On a display left of the origin, in the same points.
    assert!(holds((-870.0, 0.0), (300.0, 32.0), (-860.0, 4.0)));
}

#[test]
fn an_island_of_no_size_and_a_pointer_that_is_nowhere_hold_nothing() {
    assert!(!holds((810.0, 0.0), (0.0, 0.0), (810.0, 0.0)));
    assert!(!holds((810.0, 0.0), (-10.0, 32.0), (805.0, 4.0)));
    assert!(!holds((810.0, 0.0), (300.0, 32.0), (f64::NAN, 4.0)));
    assert!(!holds((810.0, 0.0), (300.0, 32.0), (900.0, f64::INFINITY)));
    assert!(!holds((f64::NAN, 0.0), (300.0, 32.0), (900.0, 4.0)));
}

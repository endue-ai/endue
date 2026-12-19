use serde_json::json;

use super::{Display, display_at, recentred, remember, restore, seen_from, top_centre};

const SIZE: (f64, f64) = (360.0, 72.0);

fn built_in() -> Display {
    Display {
        key: "Built-in Retina Display".into(),
        x: 0.0,
        y: 0.0,
        width: 1512.0,
        height: 982.0,
    }
}

fn studio() -> Display {
    Display {
        key: "Studio Display".into(),
        x: 1512.0,
        y: -200.0,
        width: 2560.0,
        height: 1440.0,
    }
}

#[test]
fn with_nothing_kept_it_opens_at_the_top_centre_of_the_main_display() {
    let at = restore(&json!({}), &[built_in(), studio()], SIZE);
    assert_eq!(at, Some(top_centre(&built_in(), SIZE)));
    assert_eq!(
        top_centre(&built_in(), SIZE),
        ((1512.0 - 360.0) / 2.0, 40.0)
    );
    assert_eq!(
        restore(&json!(null), &[built_in()], SIZE),
        Some((576.0, 40.0))
    );
    assert_eq!(restore(&json!({}), &[], SIZE), None);
}

#[test]
fn a_kept_place_comes_back_on_the_display_it_was_left_on() {
    let kept = remember(&json!({}), &studio(), (1612.0, 600.0));
    assert_eq!(
        kept,
        json!({ "last": "Studio Display", "places": { "Studio Display": { "x": 100.0, "y": 800.0 } } })
    );
    assert_eq!(
        restore(&kept, &[built_in(), studio()], SIZE),
        Some((1612.0, 600.0))
    );
}

#[test]
fn each_display_keeps_its_own_place_and_the_last_one_used_wins_while_connected() {
    let kept = remember(&json!({}), &built_in(), (20.0, 900.0));
    let kept = remember(&kept, &studio(), (1612.0, 600.0));
    assert_eq!(
        restore(&kept, &[built_in(), studio()], SIZE),
        Some((1612.0, 600.0))
    );
    // The studio display unplugged: the main display's own place.
    assert_eq!(restore(&kept, &[built_in()], SIZE), Some((20.0, 900.0)));
    // Back on the main display: it is the last one now.
    let kept = remember(&kept, &built_in(), (30.0, 100.0));
    assert_eq!(
        restore(&kept, &[built_in(), studio()], SIZE),
        Some((30.0, 100.0))
    );
    assert_eq!(
        kept["places"]["Studio Display"],
        json!({ "x": 100.0, "y": 800.0 })
    );
}

#[test]
fn a_place_is_held_inside_its_display() {
    // Kept on a larger resolution, or written by hand.
    let kept = json!({ "last": "Built-in Retina Display",
        "places": { "Built-in Retina Display": { "x": 4000.0, "y": -50.0 } } });
    assert_eq!(
        restore(&kept, &[built_in()], SIZE),
        Some((1512.0 - 360.0, 0.0))
    );
    let odd = json!({ "last": 3, "places": { "Built-in Retina Display": "left" } });
    assert_eq!(restore(&odd, &[built_in()], SIZE), Some((576.0, 40.0)));
}

#[test]
fn the_display_a_window_stands_on_holds_its_centre_else_is_the_nearest() {
    let displays = [built_in(), studio()];
    assert_eq!(
        display_at(&displays, (100.0, 100.0), SIZE),
        Some(&displays[0])
    );
    // Most of it over the edge: the centre decides.
    assert_eq!(
        display_at(&displays, (1400.0, 100.0), SIZE),
        Some(&displays[1])
    );
    // Off every display: the nearest one.
    assert_eq!(
        display_at(&displays, (-900.0, 300.0), SIZE),
        Some(&displays[0])
    );
    assert_eq!(display_at(&[], (0.0, 0.0), SIZE), None);
}

#[test]
fn where_she_stood_is_her_centre_from_the_desks_page() {
    // At the top centre of the built-in display, over a desk whose page starts at (100, 80).
    let at = top_centre(&built_in(), SIZE);
    assert_eq!(seen_from((100.0, 80.0), at, SIZE), (656.0, -4.0));
    // On another display to the right of the desk's: far outside the page, and still a place.
    let far = top_centre(&studio(), SIZE);
    assert_eq!(seen_from((0.0, 0.0), far, SIZE), (2792.0, -124.0));
}

#[test]
fn her_island_stands_centred_where_the_hud_at_its_full_width_does() {
    // Narrower at rest: its top left moves in by half the difference, and back out for her turn.
    let full = top_centre(&built_in(), SIZE);
    let island = recentred(full, SIZE.0, 200.0);
    assert_eq!(island, (full.0 + 80.0, full.1));
    assert_eq!(recentred(island, 200.0, SIZE.0), full);
    // Both stand on the same spot of the desk's page.
    let page = (100.0, 80.0);
    assert_eq!(
        seen_from(page, island, (200.0, SIZE.1)),
        seen_from(page, full, SIZE)
    );
    // The same width moves nothing.
    assert_eq!(recentred(full, SIZE.0, SIZE.0), full);
}

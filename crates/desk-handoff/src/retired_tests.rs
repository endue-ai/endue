//! What is kept, and until when.

use super::Retired;

#[test]
fn a_thing_let_go_is_free_once_a_frame_handed_since_is_drawn() {
    let mut retired = Retired::default();
    retired.handed(1);
    retired.retire("old");
    assert!(retired.drawn(1).is_empty(), "frame 1 may draw it");
    retired.handed(2);
    assert_eq!(retired.drawn(2), ["old"]);
    retired.handed(3);
    assert!(retired.drawn(3).is_empty(), "it went once");
}

#[test]
fn a_thing_let_go_before_any_frame_is_free_after_the_first() {
    let mut retired = Retired::default();
    retired.retire("old");
    retired.handed(1);
    assert_eq!(retired.drawn(1), ["old"]);
}

#[test]
fn a_frame_frees_what_the_frames_dropped_before_it_would_have() {
    let mut retired = Retired::default();
    for (n, thing) in [(1, "a"), (2, "b"), (3, "c")] {
        retired.handed(n);
        retired.retire(thing);
    }
    // Frame 2 was never drawn: a later one took its place.
    assert_eq!(retired.drawn(3), ["a", "b"]);
    retired.handed(4);
    assert_eq!(retired.drawn(4), ["c"]);
}

#[test]
fn what_went_with_its_device_is_kept_no_more() {
    let mut retired = Retired::default();
    retired.handed(1);
    retired.retire("a");
    retired.retire("b");
    assert_eq!(retired.forget(), ["a", "b"]);
    retired.handed(2);
    assert!(retired.drawn(2).is_empty());
}

#[test]
fn a_scene_laid_out_goes_with_the_next_frame_handed_and_only_with_it() {
    let mut retired = Retired::<()>::default();
    assert!(!retired.handed(1), "nothing was laid out");
    retired.laid_out();
    assert!(retired.scene_waits());
    assert!(retired.handed(2));
    assert!(!retired.scene_waits());
    assert!(!retired.handed(3));
}

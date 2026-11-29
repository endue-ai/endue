//! What the window does about a lost GPU device, loss by loss (#896).

use std::time::{Duration, Instant};

use super::{Losses, STEADY, Step};

const SOON: Duration = Duration::from_secs(5);

#[test]
fn a_second_loss_within_a_minute_takes_the_software_adapter_and_a_third_starts_the_desk_again() {
    let start = Instant::now();
    let mut losses = Losses::default();
    assert_eq!(losses.lost(start, true), Step::Remake);
    assert_eq!(losses.lost(start + SOON, true), Step::Software);
    assert_eq!(losses.lost(start + SOON * 2, true), Step::Restart);
}

#[test]
fn without_a_software_adapter_a_second_loss_starts_the_desk_again() {
    let start = Instant::now();
    let mut losses = Losses::default();
    assert_eq!(losses.lost(start, false), Step::Remake);
    assert_eq!(losses.lost(start + SOON, false), Step::Restart);
}

#[test]
fn a_minute_without_a_loss_starts_the_count_over() {
    let start = Instant::now();
    let mut losses = Losses::default();
    assert_eq!(losses.lost(start, false), Step::Remake);
    assert_eq!(losses.lost(start + STEADY, false), Step::Remake);
    let soon = start + STEADY + SOON;
    assert_eq!(losses.lost(soon, false), Step::Restart);
}

#[test]
fn a_desk_that_cannot_start_again_tries_a_device_a_minute_later() {
    let start = Instant::now();
    let mut losses = Losses::default();
    assert_eq!(losses.lost(start, false), Step::Remake);
    assert!(!losses.waits(start), "a device was made: nothing waits");
    assert_eq!(losses.lost(start + SOON, false), Step::Restart);
    // Something is unsaved, or the desk started again a short while ago: it runs on, drawing
    // nothing, and looks once the count starts over.
    assert_eq!(losses.due(), Some(start + SOON + STEADY));
    assert!(losses.waits(start + SOON * 2));
    let later = start + SOON + STEADY;
    assert!(!losses.waits(later));
    assert_eq!(losses.lost(later, false), Step::Remake);
    assert_eq!(losses.due(), None);
}

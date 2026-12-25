//! When the display link's thread is awake (#899, ADR 0418), without a display.

use std::sync::Arc;
use std::sync::mpsc::channel;
use std::time::{Duration, Instant};

use super::{AWAKE, Heard, Link, RUN};
use crate::compositor_window::beat::Refresh;
use crate::web_host::frames::FRAME;

const SOON: Duration = Duration::from_millis(50);
const LATE: Duration = Duration::from_secs(20);

#[test]
fn a_link_tells_while_frames_are_drawn_and_a_little_after() {
    let heard = Heard::default();
    let now = Instant::now();
    assert!(!heard.wanted(now), "nothing is drawn");
    heard.drawing(now);
    assert!(heard.wanted(now + AWAKE / 2));
    assert!(!heard.wanted(now + AWAKE));
    heard.drawing(now + AWAKE / 2);
    assert!(heard.wanted(now + AWAKE), "each frame keeps it awake");
}

#[test]
fn its_thread_sleeps_until_a_frame_is_drawn_and_ends_with_its_window() {
    let heard = Arc::new(Heard::default());
    let theirs = Arc::clone(&heard);
    let (woke, wakes) = channel();
    let thread = std::thread::spawn(move || {
        while theirs.wait() {
            let _ = woke.send(());
            while theirs.wanted(Instant::now()) {
                std::thread::sleep(Duration::from_millis(1));
            }
        }
    });
    assert!(wakes.recv_timeout(SOON).is_err(), "nothing is drawn");
    // A busy machine may wake the thread only past `AWAKE`, with nothing left to do: a run goes on.
    let end = Instant::now() + LATE;
    loop {
        heard.drawing(Instant::now());
        if wakes.recv_timeout(SOON).is_ok() {
            break;
        }
        assert!(Instant::now() < end, "frames wake it");
    }
    std::thread::sleep(AWAKE + SOON);
    while wakes.try_recv().is_ok() {}
    assert!(wakes.recv_timeout(SOON).is_err(), "it sleeps again");
    heard.stop();
    thread.join().expect("the thread ends");
    heard.drawing(Instant::now());
    assert!(!heard.wanted(Instant::now()), "nothing wakes it again");
}

#[test]
fn a_run_of_frames_wakes_the_link_and_a_carets_blink_does_not() {
    let heard = Arc::new(Heard::default());
    let link = Link::of(Arc::clone(&heard));
    let blink = Duration::from_millis(500);
    let mut now = Instant::now();
    for _ in 0..4 {
        link.frame(now, now + blink, FRAME);
        now += blink;
        assert!(!heard.wanted(now), "a blink wakes nothing");
    }
    link.frame(now, now + FRAME, FRAME);
    assert!(heard.wanted(now + FRAME), "two frames in a row do");
    let gap = FRAME * RUN;
    link.frame(now + FRAME, now + FRAME + gap, FRAME);
    assert!(
        !heard.wanted(now + FRAME + AWAKE),
        "a frame after a gap is not of the run"
    );
}

#[test]
fn a_window_with_no_link_is_told_nothing() {
    let link = Link::none();
    link.frame(Instant::now(), Instant::now(), FRAME);
    assert!(link.beat(FRAME).is_none());
    assert!(!link.changed());
}

#[test]
fn what_the_link_tells_sets_the_beat() {
    let heard = Arc::new(Heard::default());
    let link = Link::of(Arc::clone(&heard));
    assert!(link.beat(FRAME).is_none(), "nothing told yet");
    let refresh = Refresh::new(Instant::now(), Duration::from_nanos(16_666_667));
    heard.tell(refresh.expect("a refresh"));
    assert!(link.beat(FRAME).is_some());
    assert!(link.changed());
    assert!(!link.changed(), "once");
    heard.end();
    assert!(link.beat(FRAME).is_none(), "the link ended by itself");
    heard.drawing(Instant::now());
    drop(link);
    assert!(!heard.wanted(Instant::now()), "its window is gone");
}

/// Metal's and the display link's seconds are `Instant`'s clock.
#[cfg(target_os = "macos")]
#[test]
fn the_hosts_seconds_are_the_desks_clock() {
    let before = Instant::now();
    let now = super::instant(objc2_quartz_core::CACurrentMediaTime()).expect("a time");
    let after = Instant::now();
    let slack = Duration::from_micros(200);
    assert!(now + slack >= before && now <= after + slack);
    let (before, seconds) = (Instant::now(), Duration::from_secs(2));
    let later = super::instant(objc2_quartz_core::CACurrentMediaTime() + 2.0).expect("a time");
    let after = Instant::now();
    assert!(later + slack >= before + seconds && later <= after + seconds + slack);
    assert!(super::instant(f64::NAN).is_none());
}

//! The beat on a display's refreshes (#899, ADR 0418), told here as a display link would tell them.

use std::time::{Duration, Instant};

use super::super::clock::{Behind, Due};
use super::{Beat, Refresh, Told};
use crate::web_host::frames::interval;

/// A display refreshing every `every` from `first` on.
#[derive(Clone, Copy)]
struct Display {
    first: Instant,
    every: Duration,
}

impl Display {
    /// Which refresh `at` is in, counted from the first.
    fn refresh(self, at: Instant) -> u128 {
        (at - self.first).as_nanos() / self.every.as_nanos()
    }

    /// How far into its refresh `at` is.
    fn into(self, at: Instant) -> Duration {
        Duration::from_nanos(((at - self.first).as_nanos() % self.every.as_nanos()) as u64)
    }

    /// Tell `told` the refresh after `now`.
    fn tell(self, told: &mut Told, now: Instant) {
        let next = self.first + self.every * (self.refresh(now) + 1) as u32;
        told.tell(Refresh::new(next, self.every).expect("a display's refresh"));
    }

    /// The beat for frames `rate` a second, with the refresh after `now` told.
    fn beat(self, told: &mut Told, now: Instant, rate: u32) -> Beat {
        self.tell(told, now);
        told.beat(interval(rate)).expect("a beat")
    }
}

fn display(first: Instant, hz: f64) -> Display {
    Display {
        first,
        every: Duration::from_secs_f64(1.0 / hz),
    }
}

#[test]
fn a_frame_of_a_run_is_drawn_halfway_between_two_refreshes() {
    for rate in [60, 120] {
        let shown = display(Instant::now(), f64::from(rate));
        let mut told = Told::default();
        let mut behind = Behind::default();
        let (mut slot, mut drawn) = (shown.first, shown.first);
        for _ in 0..20 {
            let beat = shown.beat(&mut told, slot, rate);
            slot = beat.slot(slot, beat.after(slot) + Duration::from_micros(300));
            drawn = behind.draw_at(slot, slot + Duration::from_millis(1), interval(rate));
        }
        let before = shown.every - shown.into(slot);
        assert!(
            before.abs_diff(shown.every / 4) < Duration::from_micros(1),
            "{rate} Hz: a slot {before:?} before a refresh"
        );
        let into = shown.into(drawn);
        assert!(
            into.abs_diff(shown.every / 2) < Duration::from_micros(2),
            "{rate} Hz: drawn {into:?} into a refresh"
        );
    }
}

#[test]
fn the_slots_keep_to_the_refreshes_however_long_a_run_lasts() {
    // What an M4 Max's 60 Hz display does: its link says 16.666667 ms, and it refreshes every
    // 16.66656.
    let shown = Display {
        first: Instant::now(),
        every: Duration::from_nanos(16_666_560),
    };
    let says = Duration::from_nanos(16_666_667);
    let mut told = Told::default();
    let frames = 10 * 60 * 60;
    let (mut slot, mut timer) = (shown.first, shown.first);
    for n in 1..=frames {
        let next = shown.first + shown.every * n;
        told.tell(Refresh::new(next, says).expect("a refresh"));
        let beat = told.beat(interval(60)).expect("a beat");
        let now = beat.after(slot) + Duration::from_micros(400);
        slot = beat.slot(slot, now);
        timer = Due::beat(timer, timer + interval(60), interval(60));
    }
    let off = (shown.every - shown.into(slot)).abs_diff(shown.every / 4);
    assert!(
        off < Duration::from_micros(1),
        "{off:?} off after ten minutes"
    );
    assert_eq!(
        shown.refresh(slot),
        u128::from(frames) - 1,
        "a slot a refresh"
    );
    let drifted = timer - (shown.first + shown.every * frames);
    assert!(
        drifted > Duration::from_millis(15),
        "the desk's own beat drifts: {drifted:?} in ten minutes"
    );
}

#[test]
fn the_slots_follow_a_display_that_goes_from_60_to_120() {
    let slow = display(Instant::now(), 60.0);
    let mut told = Told::default();
    let mut slot = slow.first;
    for _ in 0..10 {
        let beat = slow.beat(&mut told, slot, 60);
        slot = beat.slot(slot, beat.after(slot));
    }
    assert!(told.changed(), "the first refresh told");
    assert!(!told.changed(), "said once");

    // The display now refreshes every 8.333 ms, from a time of its own.
    let fast = display(slot + Duration::from_micros(3_100), 120.0);
    fast.tell(&mut told, fast.first);
    assert!(
        told.changed(),
        "another interval: its display is read again"
    );
    let mut steps = Vec::new();
    for _ in 0..10 {
        let beat = fast.beat(&mut told, slot.max(fast.first), 120);
        let next = beat.slot(slot, beat.after(slot));
        steps.push(next - slot);
        slot = next;
    }
    assert!(!told.changed(), "the same interval says nothing");
    assert!(
        steps[0] > fast.every / 2 && steps[0] <= fast.every * 3 / 2,
        "the first step is near one of its own: {:?}",
        steps[0]
    );
    for step in &steps[1..] {
        assert!(
            step.abs_diff(fast.every) < Duration::from_micros(1),
            "{step:?}"
        );
    }
    let before = fast.every - fast.into(slot);
    assert!(before.abs_diff(fast.every / 4) < Duration::from_micros(1));
}

#[test]
fn the_slots_follow_the_window_to_another_display() {
    // At the same rate, 7 ms apart, then to one of 59.94 Hz.
    let start = Instant::now();
    let shown = [
        display(start, 60.0),
        display(start + Duration::from_millis(7), 60.0),
        display(start + Duration::from_millis(3), 60_000.0 / 1001.0),
    ];
    let mut told = Told::default();
    let mut slot = start + Duration::from_millis(40);
    for on in shown {
        for n in 0..10 {
            let beat = on.beat(&mut told, slot, 60);
            let next = beat.slot(slot, beat.after(slot) + Duration::from_millis(1));
            let step = next - slot;
            if n == 0 {
                assert!(step > on.every / 2 && step <= on.every * 3 / 2, "{step:?}");
            } else {
                assert!(step.abs_diff(on.every) < Duration::from_micros(1));
            }
            slot = next;
        }
        let before = on.every - on.into(slot);
        assert!(before.abs_diff(on.every / 4) < Duration::from_micros(1));
    }
}

/// Frames laid out as each is due, the first at `rest` after a rest, each handed over an eighth of a
/// refresh after its draw began: which refresh each is handed over in.
fn run_from(shown: Display, rest: Instant, rate: u32, frames: usize) -> Vec<u128> {
    let mut told = Told::default();
    let mut behind = Behind::default();
    let mut slot = rest - Duration::from_secs(5);
    let mut now = rest;
    let mut handed = Vec::new();
    for _ in 0..frames {
        let beat = shown.beat(&mut told, now, rate);
        slot = beat.slot(slot, now);
        let drawn = behind.draw_at(slot, now, interval(rate));
        handed.push(shown.refresh(drawn + shown.every / 8));
        now = beat.after(slot).max(now + Duration::from_micros(200));
    }
    handed
}

#[test]
fn a_run_from_rest_has_one_frame_a_refresh_from_wherever_it_starts() {
    let shown = display(Instant::now(), 60.0);
    for part in 0..64 {
        let rest = shown.first + shown.every * 10 + shown.every * part / 64;
        let mut behind = Behind::default();
        assert_eq!(behind.draw_at(rest, rest, shown.every), rest, "at once");
        let handed = run_from(shown, rest, 60, 30);
        for (n, pair) in handed.windows(2).enumerate() {
            assert_eq!(
                pair[1],
                pair[0] + 1,
                "from {part}/64 of a refresh, frame {}: {handed:?}",
                n + 1
            );
        }
    }
}

#[test]
fn a_frame_before_its_slot_keeps_the_one_before() {
    let shown = display(Instant::now(), 60.0);
    let mut told = Told::default();
    let beat = shown.beat(&mut told, shown.first, 60);
    let slot = beat.after(shown.first + shown.every * 3);
    for early in [1, 5, 12] {
        let now = slot + Duration::from_millis(early);
        let next = beat.slot(slot, now);
        assert!(
            next >= slot && next <= now,
            "{early} ms on: {:?}",
            next - slot
        );
    }
}

#[test]
fn a_frame_a_moment_before_its_slot_is_on_it() {
    // The frame was due by one refresh told, and another was told before it was laid out.
    let shown = display(Instant::now(), 60.0);
    let mut told = Told::default();
    let beat = shown.beat(&mut told, shown.first, 60);
    let last = beat.after(shown.first + shown.every * 3);
    let due = beat.after(last);
    for by in [Duration::from_nanos(40), Duration::from_millis(1)] {
        let later = Display {
            first: shown.first + by,
            ..shown
        };
        let beat = later.beat(&mut told, last, 60);
        assert_eq!(beat.slot(last, due), beat.after(last), "{by:?} later");
        assert!(beat.after(last) > due);
    }
}

#[test]
fn a_frame_missed_starts_again_on_the_refreshes() {
    let shown = display(Instant::now(), 60.0);
    let mut told = Told::default();
    let beat = shown.beat(&mut told, shown.first, 60);
    let last = beat.after(shown.first + shown.every * 3);
    let held = beat.after(last) + shown.every * 2 + Duration::from_millis(2);
    let slot = beat.slot(last, held);
    assert!(slot <= held && held - slot < shown.every * 5 / 4);
    let before = shown.every - shown.into(slot);
    assert!(before.abs_diff(shown.every / 4) < Duration::from_micros(1));
}

#[test]
fn a_link_that_tells_some_refreshes_changes_no_rate() {
    // A display of 120 whose link tells every other refresh: 120 slots a second all the same, on
    // its refreshes. A display of 120 the desk draws 60 on takes every other refresh, always the
    // same ones, whichever was told last.
    for (told_hz, rate) in [(60.0, 120), (120.0, 60)] {
        let shown = display(Instant::now(), told_hz);
        let every = interval(rate);
        let mut told = Told::default();
        let mut slot = shown.first + shown.every;
        for n in 0..20 {
            let beat = shown.beat(&mut told, slot, rate);
            let next = beat.slot(slot, beat.after(slot));
            let step = (next - slot).abs_diff(every);
            assert!(n == 0 || step < Duration::from_micros(2), "{step:?} off");
            slot = next;
        }
    }
}

#[test]
fn what_is_no_display_s_refresh_is_not_told() {
    let now = Instant::now();
    for every in [0, 1_000, 60_000, 1_000_000] {
        assert_eq!(Refresh::new(now, Duration::from_micros(every)), None);
    }
    // Refreshes that the display's rate has nothing to do with set no beat: the desk keeps its own.
    let mut told = Told::default();
    assert!(told.beat(interval(60)).is_none(), "nothing told");
    told.tell(Refresh::new(now, interval(100)).expect("a refresh"));
    assert!(told.beat(interval(75)).is_none(), "100 a second, and 75");
    assert!(told.beat(interval(100)).is_some());
}

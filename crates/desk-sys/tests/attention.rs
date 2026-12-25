//! Acceptance tests of #1281, #1283 and #1312 for desk-sys's attention sensor (ADR 0630, 0631,
//! 0632): the fake answers what a test sets, lock, sleep and where sound goes included, and this
//! computer's sensor reads without failing, answering `None` for what its OS cannot tell.

use std::time::Duration;

use desk_sys::attention::fake::FakeSensor;
use desk_sys::attention::{Output, Readings, Sensor, os};

#[test]
fn the_fake_answers_what_it_is_told() {
    let fake = FakeSensor::new(Readings {
        idle: Some(Duration::from_secs(3)),
        microphone: Some(true),
        ..Readings::default()
    });
    let first = fake.read();
    assert_eq!(first.idle, Some(Duration::from_secs(3)));
    assert_eq!(first.microphone, Some(true));
    assert_eq!(first.camera, None);
    fake.change(|r| {
        r.microphone = Some(false);
        r.screen_captured = Some(true);
    });
    let second = fake.read();
    assert_eq!(second.microphone, Some(false));
    assert_eq!(second.screen_captured, Some(true));
    assert_eq!(second.idle, Some(Duration::from_secs(3)));
    assert_eq!(fake.reads(), 2);
}

#[test]
fn the_fake_tells_lock_and_sleep() {
    let fake = FakeSensor::new(Readings {
        locked: Some(true),
        ..Readings::default()
    });
    assert_eq!(fake.read().locked, Some(true));
    assert_eq!(fake.read().asleep, None);
    fake.change(|r| {
        r.locked = Some(false);
        r.asleep = Some(true);
    });
    let read = fake.read();
    assert_eq!((read.locked, read.asleep), (Some(false), Some(true)));
}

#[test]
fn the_fake_tells_where_sound_goes() {
    let fake = FakeSensor::new(Readings {
        output: Some(Output::Headphones),
        ..Readings::default()
    });
    assert_eq!(fake.read().output, Some(Output::Headphones));
    fake.change(|r| r.output = Some(Output::Speakers));
    assert_eq!(fake.read().output, Some(Output::Speakers));
    fake.change(|r| r.output = None);
    assert_eq!(fake.read().output, None);
}

#[test]
fn this_computer_reads_without_panicking() {
    let sensor = os();
    let first = sensor.read();
    let second = sensor.read();
    if cfg!(not(target_os = "macos")) {
        // Only macOS keeps a timer for keys alone, and tells whether the screen is captured.
        assert_eq!(first.key_idle, None);
        assert_eq!(second.screen_captured, None);
    }
    if cfg!(target_os = "linux") {
        // No app on Linux can tell who records from a microphone.
        assert_eq!(first.microphone, None);
        // Nor where its sound goes.
        assert_eq!(first.output, None);
    }
    if let (Some(a), Some(b)) = (first.idle, second.idle) {
        assert!(a < Duration::from_secs(60 * 60 * 24 * 365 * 10) && b < Duration::MAX);
    }
}

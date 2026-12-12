//! A voice in the desk's own microphone, told from steady noise (ADR 0630), and her name heard by a
//! wake capture (ADR 0631), which is the person here. Each 20 ms frame's
//! level, which the capture computes already, is weighed against the noise floor: the tenth
//! percentile of the last 5 s, so the pauses between words set it and a fan or a road never counts.
//! A frame well over the floor is voiced. Only levels are kept, never a sample.

use std::sync::Mutex;

/// Frames in the floor's window: 5 s of 20 ms frames.
const WINDOW: usize = 250;
/// Frames before the floor stands: the first second of a capture counts nothing.
const WARM: usize = 50;
/// How often the floor is worked out again, in frames.
const EVERY: usize = 25;
/// How far over the floor a voiced frame is, and the least level that can be a voice, in dBFS.
const OVER_FLOOR: f32 = 10.0;
const LEAST: f32 = -50.0;

/// What was heard since the last look.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub(crate) struct Heard {
    pub(crate) frames: usize,
    pub(crate) voiced: usize,
    /// Her name was heard.
    pub(crate) named: bool,
}

#[derive(Default)]
struct Inner {
    levels: Vec<f32>,
    next: usize,
    floor: Option<f32>,
    since_floor: usize,
    heard: Heard,
}

/// Fed by every capture of the desk's, read by the attention tick.
#[derive(Default)]
pub(crate) struct Meter {
    inner: Mutex<Inner>,
}

impl Meter {
    /// One frame's level, in dBFS.
    pub(crate) fn hear(&self, rms_db: f32) {
        let level = if rms_db.is_finite() { rms_db } else { -120.0 };
        let mut inner = self.inner.lock().unwrap_or_else(|p| p.into_inner());
        if inner.levels.len() < WINDOW {
            inner.levels.push(level);
        } else {
            let at = inner.next;
            inner.levels[at] = level;
        }
        inner.next = (inner.next + 1) % WINDOW;
        inner.since_floor += 1;
        if inner.levels.len() >= WARM && (inner.floor.is_none() || inner.since_floor >= EVERY) {
            inner.floor = Some(tenth(&inner.levels));
            inner.since_floor = 0;
        }
        inner.heard.frames += 1;
        if inner
            .floor
            .is_some_and(|floor| level > floor + OVER_FLOOR && level > LEAST)
        {
            inner.heard.voiced += 1;
        }
    }

    /// Her name was heard: the person is here.
    pub(crate) fn named(&self) {
        self.inner
            .lock()
            .unwrap_or_else(|p| p.into_inner())
            .heard
            .named = true;
    }

    /// What was heard since the last look, and forget it.
    pub(crate) fn take(&self) -> Heard {
        let mut inner = self.inner.lock().unwrap_or_else(|p| p.into_inner());
        std::mem::take(&mut inner.heard)
    }
}

/// The tenth percentile of `levels`.
fn tenth(levels: &[f32]) -> f32 {
    let mut sorted = levels.to_vec();
    sorted.sort_by(f32::total_cmp);
    sorted[sorted.len() / 10]
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn words_with_pauses_are_voiced_and_a_fan_is_not() {
        let meter = Meter::default();
        for _ in 0..100 {
            meter.hear(-28.0);
        }
        meter.take();
        for _ in 0..100 {
            meter.hear(-28.0);
        }
        assert_eq!(meter.take().voiced, 0, "a steady fan");
        for i in 0..150 {
            meter.hear(if i % 3 == 2 { -55.0 } else { -14.0 });
        }
        let heard = meter.take();
        assert_eq!(heard.frames, 150);
        assert!(heard.voiced >= 90, "{heard:?}");
    }

    #[test]
    fn the_first_second_counts_nothing() {
        let meter = Meter::default();
        for _ in 0..WARM - 1 {
            meter.hear(-10.0);
        }
        assert_eq!(meter.take().voiced, 0);
    }
}

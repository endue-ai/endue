//! How fast and whether input goes out: the stop flag, the rate limit and the clock they run on.

use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, Instant};

/// The longest a rate-limited wait sleeps before it looks at the stop flag again.
const STOP_POLL: Duration = Duration::from_millis(10);
/// The shortest wait, so a clock that only moves when slept on always moves.
const MIN_SLEEP: Duration = Duration::from_micros(100);

/// The emergency stop. Raising it aborts every queued and running action at its next event, and
/// refuses new ones, until it is cleared: only the person (through the core) should clear it.
/// Clones share one flag; the desk holds one `Control`, so its flag stops all of the desk's input.
#[derive(Debug, Clone, Default)]
pub struct StopFlag(Arc<AtomicBool>);

impl StopFlag {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn raise(&self) {
        self.0.store(true, Ordering::SeqCst);
    }

    pub fn clear(&self) {
        self.0.store(false, Ordering::SeqCst);
    }

    pub fn is_raised(&self) -> bool {
        self.0.load(Ordering::SeqCst)
    }
}

/// At most `per_second` events a second on average, and up to `burst` at once after a pause. An AX
/// action or an app action counts as one event.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub struct RateLimit {
    pub per_second: u32,
    pub burst: u32,
}

impl RateLimit {
    /// Both at least 1.
    pub fn new(per_second: u32, burst: u32) -> Self {
        Self {
            per_second: per_second.max(1),
            burst: burst.max(1),
        }
    }
}

impl Default for RateLimit {
    /// 60 events a second, 10 at once: a double click goes out at once, a 20-step drag in about
    /// 0.2 s, a page of text in about a second.
    fn default() -> Self {
        Self::new(60, 10)
    }
}

/// Monotonic time and sleeping, injectable so tests run on a fake clock.
pub trait Clock: Send + Sync {
    /// Time since some fixed start; never goes back.
    fn now(&self) -> Duration;
    fn sleep(&self, duration: Duration);
}

/// The real clock.
#[derive(Debug, Clone, Copy)]
pub struct SystemClock {
    start: Instant,
}

impl SystemClock {
    pub fn new() -> Self {
        Self {
            start: Instant::now(),
        }
    }
}

impl Default for SystemClock {
    fn default() -> Self {
        Self::new()
    }
}

impl Clock for SystemClock {
    fn now(&self) -> Duration {
        self.start.elapsed()
    }

    fn sleep(&self, duration: Duration) {
        std::thread::sleep(duration);
    }
}

/// A token bucket over a `RateLimit`: full (`burst` tokens) at first use, refilled at `per_second`.
#[derive(Debug)]
pub(crate) struct Bucket {
    limit: RateLimit,
    tokens: f64,
    /// When `tokens` was last brought up to date; `None` before the first event.
    at: Option<Duration>,
}

/// The stop flag was raised while an event waited for its turn.
pub(crate) struct Stopped;

/// Wait for `time`, in slices of at most 10 ms, giving up as soon as `stop` is raised.
pub(crate) fn wait(clock: &dyn Clock, stop: &StopFlag, time: Duration) -> Result<(), Stopped> {
    let until = clock.now() + time;
    loop {
        if stop.is_raised() {
            return Err(Stopped);
        }
        let left = until.saturating_sub(clock.now());
        if left.is_zero() {
            return Ok(());
        }
        clock.sleep(left.clamp(MIN_SLEEP, STOP_POLL));
    }
}

/// Look every `step` whether something came about, for at most `wait`; whether it did. The first look
/// is at once and the last at the end.
#[cfg(any(target_os = "macos", target_os = "linux", test))]
pub(crate) fn within(
    clock: &dyn Clock,
    wait: Duration,
    step: Duration,
    came: &mut dyn FnMut() -> bool,
) -> bool {
    let until = clock.now() + wait;
    loop {
        if came() {
            return true;
        }
        let left = until.saturating_sub(clock.now());
        if left.is_zero() {
            return false;
        }
        clock.sleep(left.min(step).max(MIN_SLEEP));
    }
}

impl Bucket {
    pub(crate) fn new(limit: RateLimit) -> Self {
        Self {
            limit,
            tokens: 0.0,
            at: None,
        }
    }

    /// Wait until one event may go out and take its token. Waits in slices of at most 10 ms and
    /// gives up with `Stopped` as soon as `stop` is raised.
    pub(crate) fn take(&mut self, clock: &dyn Clock, stop: &StopFlag) -> Result<(), Stopped> {
        let rate = f64::from(self.limit.per_second);
        let burst = f64::from(self.limit.burst);
        loop {
            let now = clock.now();
            self.tokens = match self.at {
                None => burst,
                Some(at) => (self.tokens + now.saturating_sub(at).as_secs_f64() * rate).min(burst),
            };
            self.at = Some(now);
            // A whole token, give or take rounding in the durations.
            if self.tokens >= 1.0 - 1e-6 {
                self.tokens = (self.tokens - 1.0).max(0.0);
                return Ok(());
            }
            if stop.is_raised() {
                return Err(Stopped);
            }
            let wait = Duration::from_secs_f64((1.0 - self.tokens) / rate);
            clock.sleep(wait.clamp(MIN_SLEEP, STOP_POLL));
            if stop.is_raised() {
                return Err(Stopped);
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::fake::FakeClock;

    const MS: Duration = Duration::from_millis(1);

    #[test]
    fn what_is_there_already_costs_no_wait() {
        let clock = FakeClock::new();
        assert!(within(&clock, MS * 100, MS * 10, &mut || true));
        assert!(clock.sleeps().is_empty());
    }

    #[test]
    fn what_does_not_come_is_looked_for_to_the_end_and_no_longer() {
        let clock = FakeClock::new();
        let mut looks = 0;
        let came = within(&clock, MS * 100, MS * 30, &mut || {
            looks += 1;
            false
        });
        assert!(!came);
        assert_eq!(looks, 5, "at 0, 30, 60, 90 and 100 ms");
        assert_eq!(clock.now(), MS * 100);
    }

    #[test]
    fn a_look_that_outlasts_the_wait_is_the_only_one() {
        let clock = FakeClock::new();
        let mut looks = 0;
        let came = within(&clock, MS * 50, MS * 10, &mut || {
            looks += 1;
            clock.advance(MS * 70);
            false
        });
        assert_eq!((came, looks), (false, 1));
        assert!(!within(&clock, Duration::ZERO, MS, &mut || false));
    }

    #[test]
    fn a_step_of_nothing_still_moves_on() {
        let clock = FakeClock::new();
        assert!(!within(&clock, MS, Duration::ZERO, &mut || false));
        assert!(clock.sleeps().iter().all(|slept| *slept >= MIN_SLEEP));
    }
}

//! One app's sound, for live subtitles (ADR 0850): what an app plays, heard as a capture of its own,
//! through the same pipeline as a microphone (`pipeline`), so its frames are mono 20 ms frames at
//! the capture's rate and `End` comes once and last. Who may hear it is decided above this crate:
//! the desk alone, after the person said yes.
//!
//! `os()` is a Core Audio process tap on macOS 14.2 and later (`app_tap`), which macOS asks the
//! person for itself (System Audio Recording) and which reads no screen; none elsewhere or before.
//! macOS gives no way to read that grant: a refusal delivers silence. `FakeAppSound` is an app in
//! memory, for tests here and in the crates above.

use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::Duration;

use super::pipeline::{self, Feed};
use super::{Authorization, Capture, CaptureOptions, OnEvent, check};
use crate::Error;

/// The app to hear: its process, and its bundle id when known, which brings the helper processes
/// it plays through along (a browser plays a tab's sound from a helper of its own).
#[derive(Debug, Clone, PartialEq, Eq, Hash)]
pub struct AppTarget {
    pub pid: i32,
    pub bundle_id: Option<String>,
    /// Not played out loud while it is heard: the other side of a call of Eris's (ADR 0966).
    pub quiet: bool,
}

/// What hears one app's sound.
pub trait AppSound: Send + Sync {
    /// Hear `app` as mono frames of 20 ms at `sample_rate`, delivered to `on_event` until `stop` or
    /// a drop. A rate outside `SAMPLE_RATES` is `invalid_params`; an app whose sound the OS cannot
    /// tap (no such process, or none of its processes ever played) is `not_found`.
    fn capture(
        &self,
        app: &AppTarget,
        sample_rate: u32,
        on_event: OnEvent,
    ) -> Result<Capture, Error>;
}

/// This computer's way to hear one app: a Core Audio tap on macOS 14.2 and later, none elsewhere.
/// The app needs `NSAudioCaptureUsageDescription` in its Info.plist, or macOS refuses in silence.
#[cfg(feature = "app-sound")]
pub fn os() -> Option<Box<dyn AppSound>> {
    #[cfg(target_os = "macos")]
    {
        super::app_tap::Tap::here().map(|tap| Box::new(tap) as Box<dyn AppSound>)
    }
    #[cfg(not(target_os = "macos"))]
    {
        None
    }
}

/// How long the fake waits for room in a capture's queue, at the longest.
const FAKE_WAIT: Duration = Duration::from_secs(2);

/// An `AppSound` over apps in memory: every process plays, and the test plays the app's part,
/// pushing mono samples at the capture's own rate as the tap's IO would. It keeps the pace of each
/// capture's worker rather than drop what does not fit, so a test may play minutes at once.
#[derive(Default)]
pub struct FakeAppSound {
    open: Arc<Mutex<Vec<Open>>>,
    opened: Mutex<Vec<AppTarget>>,
    keys: AtomicU64,
}

struct Open {
    key: u64,
    pid: i32,
    feed: Feed,
}

/// Takes its capture off the app when dropped, as destroying a tap does.
struct Registration {
    open: Arc<Mutex<Vec<Open>>>,
    key: u64,
}

impl Drop for Registration {
    fn drop(&mut self) {
        lock(&self.open).retain(|open| open.key != self.key);
    }
}

impl FakeAppSound {
    pub fn new() -> Self {
        Self::default()
    }

    /// Play mono samples (-1.0 to 1.0) at the capture's rate from `pid` to every capture of it.
    pub fn push(&self, pid: i32, samples: &[f32]) {
        let feeds: Vec<Feed> = lock(&self.open)
            .iter()
            .filter(|open| open.pid == pid)
            .map(|open| open.feed.clone())
            .collect();
        for feed in feeds {
            for chunk in samples.chunks((feed.capacity() / 4).max(1)) {
                feed.wait_for_room(chunk.len(), FAKE_WAIT);
                feed.push(chunk, |sample| sample);
            }
        }
    }

    /// The app's sound ends with `error` for every capture of `pid`, as a quit app's tap does.
    pub fn fail(&self, pid: i32, error: Error) {
        for open in lock(&self.open).iter().filter(|open| open.pid == pid) {
            open.feed.fail(error.clone());
        }
    }

    /// How many captures hear `pid` now.
    pub fn open_captures(&self, pid: i32) -> usize {
        lock(&self.open)
            .iter()
            .filter(|open| open.pid == pid)
            .count()
    }

    /// Every app a capture was opened for, in order.
    pub fn opened(&self) -> Vec<AppTarget> {
        lock(&self.opened).clone()
    }
}

impl AppSound for FakeAppSound {
    fn capture(
        &self,
        app: &AppTarget,
        sample_rate: u32,
        on_event: OnEvent,
    ) -> Result<Capture, Error> {
        let options = CaptureOptions {
            device: None,
            sample_rate,
        };
        check(&options, Authorization::Authorized)?;
        let (feed, pending) = pipeline::prepare(sample_rate, 1, sample_rate)?;
        let key = self.keys.fetch_add(1, Ordering::Relaxed);
        let registration = Registration {
            open: Arc::clone(&self.open),
            key,
        };
        let worker = pending.start(on_event)?;
        lock(&self.open).push(Open {
            key,
            pid: app.pid,
            feed,
        });
        lock(&self.opened).push(app.clone());
        Ok(Capture::new(Box::new(registration), worker))
    }
}

fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(|e| e.into_inner())
}

//! What the computer tells of the person, for reading the room (ADR 0630): how long since their
//! last input and last key, whether another program captures from a microphone, whether a camera
//! runs, whether the screen is captured (shared or recorded), whether the OS says something
//! presents, whether the screen is locked or the displays asleep (ADR 0631), and whether sound goes
//! to headphones or speakers (ADR 0632). desk-core turns these into the attention state Eris speaks
//! by.
//!
//! Only flags and timers are read: never a sound, a camera frame or a picture of the screen. Each
//! reading is `None` where this computer has no way to tell it, never an error, so a desk on any OS
//! reads what it can. `os()` is macOS's own calls (`mac`), Windows's (`windows`) and Linux's
//! (`linux`), and none elsewhere; `fake` answers what a test sets.

use std::sync::Arc;
use std::time::Duration;

pub mod fake;
#[cfg(target_os = "linux")]
mod linux;
#[cfg(target_os = "macos")]
mod mac;
#[cfg(windows)]
mod windows;

/// Where the computer's sound goes now.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Output {
    /// Headphones, earbuds or a headset, wired or wireless: only the person hears.
    Headphones,
    /// Speakers, a display's or a TV's sound, a line out: the room hears.
    Speakers,
}

/// One reading of the computer. `None` is what this computer cannot tell.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct Readings {
    /// Since the person's last input anywhere: a key, the pointer, a click or a scroll.
    pub idle: Option<Duration>,
    /// Since the person's last key press anywhere.
    pub key_idle: Option<Duration>,
    /// Another program than the desk captures from a microphone.
    pub microphone: Option<bool>,
    /// A camera runs, whoever runs it (the desk's own hand tracker included).
    pub camera: Option<bool>,
    /// The screen is captured: shared in a call or recorded.
    pub screen_captured: Option<bool>,
    /// The OS says an app presents or runs full screen.
    pub presenting: Option<bool>,
    /// The screen is locked.
    pub locked: Option<bool>,
    /// The displays sleep, or the screen saver runs.
    pub asleep: Option<bool>,
    /// Where sound goes: the OS's default output device.
    pub output: Option<Output>,
}

/// Reads the computer. Each read is quick (no process is started) and safe from any thread.
pub trait Sensor: Send + Sync {
    fn read(&self) -> Readings;
}

/// A computer that tells nothing.
#[derive(Debug, Default, Clone, Copy)]
pub struct Nothing;

impl Sensor for Nothing {
    fn read(&self) -> Readings {
        Readings::default()
    }
}

/// This computer's sensor: macOS's, Windows's and Linux's own calls, and nothing elsewhere.
pub fn os() -> Arc<dyn Sensor> {
    #[cfg(target_os = "macos")]
    {
        Arc::new(mac::Mac::new())
    }
    #[cfg(windows)]
    {
        Arc::new(windows::Windows::new())
    }
    #[cfg(target_os = "linux")]
    {
        Arc::new(linux::Linux::new())
    }
    #[cfg(not(any(target_os = "macos", windows, target_os = "linux")))]
    {
        Arc::new(Nothing)
    }
}

/// Seconds as a duration, `None` for what is not a finite, non-negative number.
#[cfg_attr(not(target_os = "macos"), allow(dead_code))]
pub(crate) fn seconds(value: f64) -> Option<Duration> {
    (value.is_finite() && value >= 0.0).then(|| Duration::from_secs_f64(value.min(1.0e9)))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn seconds_refuse_what_is_no_time() {
        assert_eq!(seconds(1.5), Some(Duration::from_millis(1500)));
        assert_eq!(seconds(-1.0), None);
        assert_eq!(seconds(f64::NAN), None);
        assert_eq!(seconds(f64::INFINITY), None);
    }
}

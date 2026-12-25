//! Hands in front of the camera (ADR 0510): a tracker opens the camera and reports, for each frame,
//! every hand it sees as 21 points. Who may track is decided above this crate; here a [`Tracker`]
//! only asks the OS for the camera and tracks. Frames never leave the computer and are never kept:
//! a frame is read for its points and let go.
//!
//! Points are mirrored as the person sees themselves, as fractions of the frame from its top left
//! corner, in [`Joint`] order. `os()` is AVFoundation's capture with Vision's hand pose on macOS
//! (`macos`); there is none elsewhere yet. `fake` replays scripted frames for tests, here and in
//! the crates above.

use std::time::Duration;

use crate::Error;
pub use crate::audio::Authorization;

pub mod fake;
#[cfg(all(feature = "hands", target_os = "macos"))]
mod macos;

/// How many points a hand has.
pub const POINTS: usize = 21;
/// The picture's shape a tracker asks its camera for, 640 by 480.
pub const ASPECT: f64 = 4.0 / 3.0;
/// The most hands a frame reports.
pub const MAX_HANDS: usize = 2;
/// Frames a second a tracker aims for when none is asked.
pub const DEFAULT_FPS: u32 = 30;
/// The frames a second a caller may ask for.
pub const FPS_RANGE: std::ops::RangeInclusive<u32> = 15..=60;

/// The 21 points of a hand, in the order a [`Hand`]'s points come.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Joint {
    Wrist,
    ThumbCmc,
    ThumbMcp,
    ThumbIp,
    ThumbTip,
    IndexMcp,
    IndexPip,
    IndexDip,
    IndexTip,
    MiddleMcp,
    MiddlePip,
    MiddleDip,
    MiddleTip,
    RingMcp,
    RingPip,
    RingDip,
    RingTip,
    LittleMcp,
    LittlePip,
    LittleDip,
    LittleTip,
}

impl Joint {
    /// Every joint, in order.
    pub const ALL: [Joint; POINTS] = [
        Joint::Wrist,
        Joint::ThumbCmc,
        Joint::ThumbMcp,
        Joint::ThumbIp,
        Joint::ThumbTip,
        Joint::IndexMcp,
        Joint::IndexPip,
        Joint::IndexDip,
        Joint::IndexTip,
        Joint::MiddleMcp,
        Joint::MiddlePip,
        Joint::MiddleDip,
        Joint::MiddleTip,
        Joint::RingMcp,
        Joint::RingPip,
        Joint::RingDip,
        Joint::RingTip,
        Joint::LittleMcp,
        Joint::LittlePip,
        Joint::LittleDip,
        Joint::LittleTip,
    ];
}

/// One point: `x` and `y` from 0 to 1 from the frame's top left, mirrored; `c` the tracker's
/// confidence from 0 to 1, 0 when the point was not found.
#[derive(Debug, Clone, Copy, PartialEq, Default)]
pub struct Point {
    pub x: f64,
    pub y: f64,
    pub c: f64,
}

impl Point {
    /// A point with every value held to 0..=1; a value that is not a number becomes 0.
    pub fn clamped(x: f64, y: f64, c: f64) -> Self {
        let unit = |v: f64| {
            if v.is_nan() { 0.0 } else { v.clamp(0.0, 1.0) }
        };
        Self {
            x: unit(x),
            y: unit(y),
            c: unit(c),
        }
    }
}

/// Which hand, as the person knows their hands.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Side {
    Left,
    Right,
    Unknown,
}

/// One hand in a frame.
#[derive(Debug, Clone, PartialEq)]
pub struct Hand {
    pub side: Side,
    /// How sure the tracker is that it is a hand, from 0 to 1.
    pub score: f64,
    pub points: [Point; POINTS],
}

/// The hands one frame shows; `at` is the time since tracking started.
#[derive(Debug, Clone, PartialEq)]
pub struct Frame {
    pub at: Duration,
    /// The picture's width over its height: a point's `x` is a fraction of the one, its `y` of the
    /// other, so a hand is measured with `x` times this.
    pub aspect: f64,
    pub hands: Vec<Hand>,
}

/// Why tracking ended.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum End {
    /// Its caller stopped it.
    Stopped,
    /// The OS took the camera grant back.
    Revoked,
    /// The camera failed or vanished, with what went wrong.
    Device(String),
}

/// What a tracking calls with each frame, on a thread of its own, in order.
pub type OnFrame = Box<dyn FnMut(Frame) + Send>;
/// What a tracking calls once when it ends, whatever ended it.
pub type OnEnd = Box<dyn FnOnce(End) + Send>;

/// Tracks hands through the camera.
pub trait Tracker: Send + Sync {
    /// Whether a camera is connected now. Never prompts.
    fn has_camera(&self) -> bool;
    /// The OS's camera grant. Never prompts.
    fn authorization(&self) -> Authorization;
    /// Ask the OS once, showing its prompt if the person was never asked, and block until it
    /// answers. Returns the authorization afterwards.
    fn request_access(&self) -> Result<Authorization, Error>;
    /// Open the camera and track at about `fps` frames a second (held to [`FPS_RANGE`]):
    /// `permission_denied` unless the grant is `Authorized`, `not_found` without a camera.
    /// `on_frame` hears every frame, with or without hands, until the tracking ends; `on_end` once.
    fn start(&self, fps: u32, on_frame: OnFrame, on_end: OnEnd)
    -> Result<Box<dyn Tracking>, Error>;
}

/// One running tracking. Dropping it stops it as `stop` does.
pub trait Tracking: Send {
    /// Stop and close the camera; `on_end` hears `Stopped` unless the tracking already ended.
    fn stop(self: Box<Self>);
}

/// `fps` held to [`FPS_RANGE`].
pub fn fps(asked: u32) -> u32 {
    asked.clamp(*FPS_RANGE.start(), *FPS_RANGE.end())
}

/// The time between two frames at `fps`.
pub fn interval(fps: u32) -> Duration {
    Duration::from_millis(1000 / u64::from(self::fps(fps)))
}

/// Whether a frame that comes `since` after the last one kept is kept too, at one every `every`. A
/// camera's frames come a little early or late: one that is early by up to a quarter of `every` is
/// still the next, or a camera at the very rate asked would lose a frame for each early one.
pub fn is_due(since: Duration, every: Duration) -> bool {
    since >= every * 3 / 4
}

/// The OS tracker: the camera with Vision's hand pose on macOS. `None` elsewhere. The app needs
/// `NSCameraUsageDescription` in its Info.plist before it calls `request_access` there.
#[cfg(feature = "hands")]
pub fn os() -> Option<Box<dyn Tracker>> {
    #[cfg(target_os = "macos")]
    {
        Some(Box::new(macos::CameraTracker))
    }
    #[cfg(not(target_os = "macos"))]
    {
        None
    }
}

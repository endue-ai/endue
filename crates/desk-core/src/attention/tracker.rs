//! From one reading to the next, which signals hold (ADR 0630). A signal counts only once it held
//! for a moment and ends after a pause, so a glance at a call app, a one-off screenshot or a cough
//! does not hush Eris, and she waits for a real pause before she speaks:
//!
//! - meeting and sharing count after 2 s and end 5 s after; presenting counts after 2 s and ends 3 s
//!   after;
//! - typing is a key in at least 3 of the last 5 readings' seconds, and ends 2.5 s after the last key;
//! - speaking is a reading in which at least 3 frames in 10 were voiced, and ends 1.5 s after;
//! - focus and idle hold as the computer says, at once;
//! - away (ADR 0631) holds at once while the screen is locked or asleep, and after the away time
//!   without input or her name heard, unless a meeting or a presentation holds; it ends at the next
//!   input, unlock or her name. Locked or asleep also closes her ear (`listen` false);
//! - asked (ADR 0632) holds at once while a noted moment is here again (`notes::asked`).

use std::collections::VecDeque;
use std::time::{Duration, SystemTime};

use desk_bridge::{AttentionOutput, AttentionSignal as S};
use desk_sys::attention::{Output, Readings};

use super::meter::Heard;
use super::notes::{self, Moment};
use super::scene::Scene;
use super::{HUSH, SIGNALS};

/// A key pressed this recently counts the reading as typed in.
const KEYED: Duration = Duration::from_millis(1200);
/// The window typing is counted over, how many readings in it make a burst, and the pause that ends it.
const BURST_OVER: Duration = Duration::from_secs(5);
const BURST: usize = 3;
const TYPING_PAUSE: Duration = Duration::from_millis(2500);
/// Speaking ends after this much quiet; with no frame for 5 s, it is unknown.
const SPEAKING_PAUSE: Duration = Duration::from_millis(1500);
const DEAF_AFTER: Duration = Duration::from_secs(5);
/// No input this long is idle.
pub(crate) const IDLE_AFTER: Duration = Duration::from_secs(60);

/// What one reading brings.
#[derive(Debug, Clone, Default)]
pub(crate) struct Input {
    pub(crate) readings: Readings,
    /// The screen, when a computer driver serves.
    pub(crate) scene: Option<Scene>,
    pub(crate) heard: Heard,
    /// The desk's own hand tracker runs the camera now.
    pub(crate) hands: bool,
    /// The desk's do-not-disturb, and the OS's where it is read.
    pub(crate) dnd: bool,
    pub(crate) os_focus: Option<bool>,
    /// Each signal's switch, in the order of `SIGNALS`.
    pub(crate) switches: [bool; SIGNALS.len()],
    /// Her HUD shows while the screen is shared.
    pub(crate) hud_while_sharing: bool,
    /// No input this long is away.
    pub(crate) away_after: Duration,
    /// The desk's own process.
    pub(crate) me: i32,
    /// The moments the person asked her not to speak first in.
    pub(crate) notes: Vec<Moment>,
}

/// The signals now, and what they mean for her.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct Snapshot {
    pub(crate) active: Vec<S>,
    pub(crate) unknown: Vec<S>,
    pub(crate) voice: bool,
    pub(crate) hud: bool,
    pub(crate) listen: bool,
    pub(crate) app: Option<String>,
    pub(crate) output: Option<AttentionOutput>,
}

impl Default for Snapshot {
    fn default() -> Self {
        Self {
            active: Vec::new(),
            unknown: Vec::new(),
            voice: true,
            hud: true,
            listen: true,
            app: None,
            output: None,
        }
    }
}

/// A signal that changes only once the change held for `rise` (on) or `fall` (off).
#[derive(Debug, Clone)]
struct Steady {
    rise: Duration,
    fall: Duration,
    on: bool,
    since: Option<SystemTime>,
}

impl Steady {
    const fn new(rise: Duration, fall: Duration) -> Self {
        Self {
            rise,
            fall,
            on: false,
            since: None,
        }
    }

    fn feed(&mut self, raw: bool, now: SystemTime) -> bool {
        if raw == self.on {
            self.since = None;
            return self.on;
        }
        let since = *self.since.get_or_insert(now);
        let wait = if raw { self.rise } else { self.fall };
        if elapsed(since, now) >= wait {
            self.on = raw;
            self.since = None;
        }
        self.on
    }
}

fn elapsed(since: SystemTime, now: SystemTime) -> Duration {
    now.duration_since(since).unwrap_or_default()
}

/// The signals' memory from one reading to the next.
#[derive(Debug, Clone)]
pub(crate) struct Tracker {
    meeting: Steady,
    sharing: Steady,
    presenting: Steady,
    keyed: VecDeque<(SystemTime, bool)>,
    typing: bool,
    voiced_at: Option<SystemTime>,
    heard_at: Option<SystemTime>,
    named_at: Option<SystemTime>,
    app: Option<String>,
}

impl Default for Tracker {
    fn default() -> Self {
        let s = Duration::from_secs;
        Self {
            meeting: Steady::new(s(2), s(5)),
            sharing: Steady::new(s(2), s(5)),
            presenting: Steady::new(s(2), s(3)),
            keyed: VecDeque::new(),
            typing: false,
            voiced_at: None,
            heard_at: None,
            named_at: None,
            app: None,
        }
    }
}

impl Tracker {
    /// Take one reading at `now`.
    pub(crate) fn step(&mut self, input: &Input, now: SystemTime) -> Snapshot {
        let r = &input.readings;
        let mut on = [false; SIGNALS.len()];
        let mut known = [true; SIGNALS.len()];

        // A meeting: the microphone or the camera used elsewhere, a meeting's window, or a meeting
        // app in front when neither device can be read.
        let microphone = r.microphone;
        let camera = if input.hands { None } else { r.camera };
        let scene = input.scene.as_ref();
        let window = scene.and_then(Scene::meeting_window);
        let front = scene.and_then(Scene::meeting_app);
        let blind = microphone.is_none() && camera.is_none();
        let raw = microphone == Some(true)
            || camera == Some(true)
            || window.is_some()
            || (blind && front.is_some());
        if raw {
            self.app = window.or(front).or(self.app.take());
        }
        on[0] = self.meeting.feed(raw, now);
        if !on[0] && !raw {
            self.app = None;
        }
        known[0] = !blind || scene.is_some();

        // The screen shared: the OS's flag or a call's sharing bar.
        let bar = scene.is_some_and(Scene::sharing_bar);
        on[1] = self
            .sharing
            .feed(r.screen_captured == Some(true) || bar, now);
        known[1] = r.screen_captured.is_some() || scene.is_some_and(Scene::titles);

        // Presenting: the OS says so, or the app in front fills a display.
        let full = scene.is_some_and(|s| s.full_screen(input.me));
        on[2] = self
            .presenting
            .feed(r.presenting == Some(true) || full, now);
        known[2] = r.presenting.is_some() || scene.is_some_and(|s| !s.displays.is_empty());

        on[3] = self.speaking(input.heard, now);
        known[3] = self
            .heard_at
            .is_some_and(|at| elapsed(at, now) < DEAF_AFTER);

        on[4] = self.typing(r.key_idle, now);
        known[4] = r.key_idle.is_some();

        on[5] = input.dnd || input.os_focus == Some(true);

        on[6] = r.idle.is_some_and(|idle| idle >= IDLE_AFTER);
        known[6] = r.idle.is_some();

        // Away: locked or asleep at once; else the away time without input or her name, unless a
        // call or a presentation shows the person is there.
        if input.heard.named {
            self.named_at = Some(now);
        }
        let shut = r.locked == Some(true) || r.asleep == Some(true);
        let quiet = r.idle.map(|idle| match self.named_at {
            Some(at) => idle.min(elapsed(at, now)),
            None => idle,
        });
        let busy = on[0] || on[2];
        on[7] = shut || (!busy && quiet.is_some_and(|quiet| quiet >= input.away_after));
        known[7] = r.idle.is_some() || r.locked.is_some() || r.asleep.is_some();

        // Asked: a noted moment again, by the app in front and the other signals that hold.
        let holding: Vec<S> = (SIGNALS.into_iter().zip(on).zip(input.switches))
            .filter(|((_, on), switched)| *on && *switched)
            .map(|((signal, _), _)| signal)
            .collect();
        let front = scene
            .and_then(|s| s.front.as_ref())
            .map(|app| app.name.as_str());
        on[8] = notes::asked(&input.notes, front, &holding);

        let mut snapshot = Snapshot::default();
        for (i, signal) in SIGNALS.into_iter().enumerate() {
            if !input.switches[i] {
                continue;
            }
            if on[i] {
                snapshot.active.push(signal);
            } else if !known[i] {
                snapshot.unknown.push(signal);
            }
        }
        snapshot.voice = !HUSH.iter().any(|s| snapshot.active.contains(s));
        let sharing = snapshot.active.contains(&S::Sharing);
        snapshot.hud = !(sharing && !input.hud_while_sharing);
        snapshot.listen = !shut;
        if snapshot.active.contains(&S::Meeting) {
            snapshot.app.clone_from(&self.app);
        }
        snapshot.output = r.output.map(|output| match output {
            Output::Headphones => AttentionOutput::Headphones,
            Output::Speakers => AttentionOutput::Speakers,
        });
        snapshot
    }

    fn speaking(&mut self, heard: Heard, now: SystemTime) -> bool {
        if heard.frames > 0 {
            self.heard_at = Some(now);
        }
        if heard.frames >= 10 && heard.voiced * 10 >= heard.frames * 3 {
            self.voiced_at = Some(now);
        }
        self.voiced_at
            .is_some_and(|at| elapsed(at, now) < SPEAKING_PAUSE)
    }

    fn typing(&mut self, key_idle: Option<Duration>, now: SystemTime) -> bool {
        let Some(key_idle) = key_idle else {
            self.keyed.clear();
            self.typing = false;
            return false;
        };
        self.keyed.push_back((now, key_idle < KEYED));
        while self
            .keyed
            .front()
            .is_some_and(|(at, _)| elapsed(*at, now) > BURST_OVER)
        {
            self.keyed.pop_front();
        }
        let burst = self.keyed.iter().filter(|(_, keyed)| *keyed).count() >= BURST;
        // A burst starts it; a pause ends it, whatever the window still counts.
        self.typing = key_idle < TYPING_PAUSE && (burst || self.typing);
        self.typing
    }
}

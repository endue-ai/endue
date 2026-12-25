//! attention.* (ADR 0630): reading the room. A thread (`start_attention`) reads the computer every
//! second through the injected sensor (`Core::with_attention`: desk-sys's in the app, its fake in
//! tests), the screen every 2 s through the computer driver, the OS's do-not-disturb every 10 s,
//! and the levels of the desk's own captures as they come (`meter`); `attention::tracker` turns
//! them into the signals that hold. Each change reaches the runtime alone as `attention.changed`;
//! `attention.get` answers the state now. A signal whose desk setting `eris.attention.<signal>` is
//! false never holds. The state lives in memory; only the timing notes are kept, in the core's own
//! store on this computer (`core_attention_notes`, ADR 0632).

use std::sync::{Arc, Mutex, MutexGuard};
use std::time::{Duration, SystemTime};

use desk_bridge::{
    AttentionChangedData, AttentionChangedEvent, AttentionGetParams, AttentionGetResult,
    AttentionState, BridgeEvent, ErrorCode,
};
use desk_computer::apps::App;
use desk_computer::screen::Window;
use desk_sys::attention::{Readings, Sensor};
use serde_json::Value;

use crate::attention::meter::Meter;
use crate::attention::notes::{Moment, kept};
use crate::attention::scene::Scene;
use crate::attention::tracker::{Input, Snapshot, Tracker};
use crate::attention::{AWAY_AFTER, AWAY_MINUTES, DND, SIGNALS, WHILE_SHARING, switch_key};
use crate::handler::{Answer, Core, error, json};
use crate::time::rfc3339_millis;

#[path = "core_attention_notes.rs"]
mod notes;
use notes::Notes;

/// The caller the runtime calls as: the only one attention.* answers and tells.
pub(crate) const RUNTIME: &str = "desk";
/// How often the screen and the OS's do-not-disturb are read again.
const SCENE_EVERY: Duration = Duration::from_millis(1900);
const FOCUS_EVERY: Duration = Duration::from_secs(10);
/// The desk setting that turns hand gestures on: the camera runs while it is.
const HANDS: &str = "hands.enabled";

/// What `Core` keeps for attention.*.
pub(crate) struct Seat {
    sensor: Option<Arc<dyn Sensor>>,
    /// The levels of the desk's own captures, fed as their frames come.
    pub(crate) meter: Arc<Meter>,
    inner: Mutex<Inner>,
    /// The timing notes and the moments a note can name.
    pub(crate) notes: Notes,
}

impl Default for Seat {
    fn default() -> Self {
        Self {
            sensor: None,
            meter: Arc::default(),
            inner: Mutex::new(Inner::default()),
            notes: Notes::default(),
        }
    }
}

#[derive(Default)]
struct Inner {
    tracker: Tracker,
    snapshot: Snapshot,
    since: Option<SystemTime>,
    ticked: bool,
    scene: Option<(SystemTime, Option<Scene>)>,
    focus: Option<(SystemTime, Option<bool>)>,
    /// The app last in front other than the desk, for live subtitles (ADR 0850).
    other: Option<App>,
}

impl Core {
    /// The computer's sensor attention.* reads; without one, only the screen, the microphone's
    /// levels and the desk's own settings tell anything.
    pub fn with_attention(mut self, sensor: Arc<dyn Sensor>) -> Self {
        self.attention.sensor = Some(sensor);
        self
    }

    /// Read the room every `period` on a thread of its own, which ends with the core.
    pub fn start_attention(self: &Arc<Self>, period: Duration) {
        let core = Arc::downgrade(self);
        let spawned = std::thread::Builder::new()
            .name("desk-attention".to_owned())
            .spawn(move || {
                loop {
                    std::thread::sleep(period);
                    let Some(core) = core.upgrade() else { return };
                    core.tick_attention();
                }
            });
        drop(spawned);
    }

    /// Read the room now, by the core's clock.
    pub fn tick_attention(&self) {
        self.tick_attention_at(self.clock.now());
    }

    /// Read the room at `now`, and tell the runtime when the state changed.
    pub fn tick_attention_at(&self, now: SystemTime) {
        let readings = self
            .attention
            .sensor
            .as_ref()
            .map_or_else(Readings::default, |sensor| sensor.read());
        let layers = self.layers();
        let desk = |key: &str| layers.in_force(RUNTIME, key).map(|(value, _)| value);
        let mut switches = [true; SIGNALS.len()];
        for (i, signal) in SIGNALS.into_iter().enumerate() {
            switches[i] = desk(switch_key(signal)) != Some(Value::Bool(false));
        }
        let mut input = Input {
            readings,
            scene: None,
            heard: self.attention.meter.take(),
            hands: desk(HANDS) == Some(Value::Bool(true)),
            dnd: desk(DND) == Some(Value::Bool(true)),
            os_focus: None,
            switches,
            hud_while_sharing: desk(WHILE_SHARING).as_ref().and_then(Value::as_str) == Some("hud"),
            away_after: away_after(desk(AWAY_AFTER)),
            me: i32::try_from(std::process::id()).unwrap_or(i32::MAX),
            notes: self.noted(),
        };
        let changed = {
            let mut inner = lock(&self.attention.inner);
            input.scene = match &inner.scene {
                Some((at, scene)) if elapsed(*at, now) < SCENE_EVERY => scene.clone(),
                _ => {
                    let scene = self.computer.computer().ok().map(|c| Scene::read(&*c));
                    inner.scene = Some((now, scene.clone()));
                    scene
                }
            };
            let me = input.me;
            if let Some(front) = (input.scene.as_ref())
                .and_then(|scene| scene.front.clone())
                .filter(|front| front.pid != me)
            {
                inner.other = Some(front);
            }
            input.os_focus = match inner.focus {
                Some((at, focus)) if elapsed(at, now) < FOCUS_EVERY => focus,
                _ => {
                    let focus = self.system().focus().ok();
                    inner.focus = Some((now, focus));
                    focus
                }
            };
            let snapshot = inner.tracker.step(&input, now);
            let front = (input.scene.as_ref())
                .and_then(|scene| scene.front.as_ref())
                .map(|app| app.name.clone());
            self.attention.notes.moment(
                now,
                Moment {
                    app: front,
                    signals: kept(&snapshot.active),
                },
            );
            let changed = snapshot != inner.snapshot || !inner.ticked;
            inner.ticked = true;
            if changed {
                inner.snapshot = snapshot;
                inner.since = Some(now);
            }
            changed.then(|| state(&inner))
        };
        if let Some(state) = changed {
            let event = AttentionChangedEvent {
                event: Default::default(),
                data: AttentionChangedData { state },
            };
            self.events().publish_to(
                vec![RUNTIME.to_owned()],
                BridgeEvent::AttentionChanged(event),
            );
        }
    }

    /// The attention state now, for the rest of the core; read once if it never was.
    pub fn attention(&self) -> AttentionState {
        if !lock(&self.attention.inner).ticked {
            self.tick_attention();
        }
        state(&lock(&self.attention.inner))
    }

    /// The app whose sound live subtitles hear when the call names none (ADR 0850): the meeting's
    /// window on screen, else the app in front, else the one last in front, never the desk.
    pub(crate) fn heard_app(&self) -> Option<App> {
        let me = i32::try_from(std::process::id()).unwrap_or(i32::MAX);
        let scene = self.scene_now();
        let meeting = scene.as_ref().and_then(Scene::meeting).map(window_app);
        let front = scene.and_then(|scene| scene.front);
        let other = lock(&self.attention.inner).other.clone();
        [meeting, front, other]
            .into_iter()
            .flatten()
            .find(|app| app.pid != me)
    }

    /// What the desk knows of process `pid`: its name and bundle id from the screen, where it shows.
    pub(crate) fn app_of(&self, pid: i32) -> App {
        let scene = self.scene_now();
        let other = lock(&self.attention.inner).other.clone();
        let window = (scene.as_ref())
            .and_then(|scene| scene.windows.iter().find(|w| w.pid == pid))
            .map(window_app);
        [scene.and_then(|scene| scene.front), other, window]
            .into_iter()
            .flatten()
            .find(|app| app.pid == pid)
            .unwrap_or_else(|| window_app_of(pid, String::new(), None))
    }

    /// The windows on the screen, as last read.
    pub(crate) fn windows_on_screen(&self) -> Vec<Window> {
        self.scene_now()
            .map(|scene| scene.windows)
            .unwrap_or_default()
    }

    /// The screen as last read, read again when it is older than a look.
    fn scene_now(&self) -> Option<Scene> {
        let now = self.clock.now();
        let cached = match &lock(&self.attention.inner).scene {
            Some((at, scene)) if elapsed(*at, now) < SCENE_EVERY => Some(scene.clone()),
            _ => None,
        };
        cached.unwrap_or_else(|| self.computer.computer().ok().map(|c| Scene::read(&*c)))
    }

    pub(crate) fn attention_get(&self, caller: &str, _params: AttentionGetParams) -> Answer {
        if caller != RUNTIME {
            let only = "only the desk itself reads the room";
            return Err(error(ErrorCode::Forbidden, only.to_owned()));
        }
        json(AttentionGetResult {
            state: self.attention(),
        })
    }
}

fn state(inner: &Inner) -> AttentionState {
    let snapshot = &inner.snapshot;
    AttentionState {
        active: snapshot.active.clone(),
        unknown: snapshot.unknown.clone(),
        voice: snapshot.voice,
        hud: snapshot.hud,
        listen: snapshot.listen,
        output: snapshot.output,
        app: snapshot.app.clone(),
        since: rfc3339_millis(inner.since.unwrap_or(SystemTime::UNIX_EPOCH)),
    }
}

/// A window's app, as an app.
fn window_app(window: &Window) -> App {
    window_app_of(window.pid, window.app.clone(), window.bundle_id.clone())
}

fn window_app_of(pid: i32, name: String, bundle_id: Option<String>) -> App {
    App {
        pid,
        name,
        bundle_id,
        path: None,
        active: false,
        hidden: false,
        regular: true,
    }
}

/// The away time the desk setting says, in whole minutes from 1 to 60.
fn away_after(value: Option<Value>) -> Duration {
    let minutes = value
        .as_ref()
        .and_then(Value::as_u64)
        .unwrap_or(AWAY_MINUTES);
    Duration::from_secs(minutes.clamp(1, 60) * 60)
}

fn elapsed(since: SystemTime, now: SystemTime) -> Duration {
    now.duration_since(since).unwrap_or_default()
}

fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
}

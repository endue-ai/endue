//! hands.* (ADR 0510): hand gestures in front of the camera. The runtime starts and stops one
//! tracking over the injected tracker (`Core::with_hands`: desk-sys's camera with Vision in the
//! app, its fake in tests); each frame reaches the runtime alone as `hands.frame`, and
//! `hands.ended` comes once, last. Frames are never kept. `hands.pointer` acts with the system
//! pointer for a gesture through desk-computer: a gesture is the person's own act, as a key they
//! press is (ADR 0444), so its guard allows it, while the desk's stop refuses it. Only the runtime
//! may call any of them, which does while the person has hand gestures on.

use std::sync::{Arc, Mutex, MutexGuard, Weak};
use std::time::{Duration, Instant};

use desk_bridge::{
    BridgeEvent, ErrorCode, Hand as BridgeHand, HandPoint, HandSide, HandsEndReason,
    HandsEndedData, HandsEndedEvent, HandsFrameData, HandsFrameEvent, HandsPointerAct,
    HandsPointerParams, HandsPointerResult, HandsStartParams, HandsStartResult, HandsStopParams,
    HandsStopResult,
};
use desk_computer::input::{Button, Mouse};
use desk_computer::{Action, Control, Point, RateLimit, Verdict};
use desk_sys::hands::{self, Authorization, End, Frame, Side, Tracker, Tracking};

use crate::events::EventBus;
use crate::handler::{Answer, Core, error, json, sys_error};

/// The caller the person's own chrome speaks as: the only one hands.* serves.
const RUNTIME: &str = "desk";
/// Pointer acts a second, and how many may come at once: a hand moves the pointer at the camera's
/// rate, so far above an agent's.
const POINTER_RATE: (u32, u32) = (240, 60);
/// A double click this soon after a click is its second press.
const AGAIN: Duration = Duration::from_secs(1);

/// The tracker, the tracking in force and the pointer: what `Core` keeps for hands.*.
#[derive(Default)]
pub(crate) struct Hands {
    tracker: Option<Arc<dyn Tracker>>,
    tracking: Arc<Mutex<Option<Running>>>,
    pointer: Mutex<Option<Pointer>>,
    /// Where the person pointed, for a line that says "this" (ADR 0617).
    pub(crate) marks: crate::eris_point::Marks,
}

struct Running {
    key: u64,
    fps: u32,
    tracking: Box<dyn Tracking>,
}

/// The pointer's own control, where a press began (a drag is posted when it is released), and the
/// last click with when it was made, until anything but a move follows it.
struct Pointer {
    control: Arc<Control>,
    pressed: Option<Point>,
    clicked: Option<(Point, Instant)>,
}

impl Core {
    /// The camera's hand tracker hands.start opens; without one it answers `unsupported`.
    pub fn with_hands(mut self, tracker: Arc<dyn Tracker>) -> Self {
        self.hands.tracker = Some(tracker);
        self
    }

    /// The camera's access now, none without a tracker (system.access, ADR 0643). Reads only.
    pub(crate) fn camera_access(&self) -> Option<Authorization> {
        self.hands
            .tracker
            .as_ref()
            .map(|tracker| tracker.authorization())
    }

    /// Ask for the camera: the system's prompt, the first time (system.accessOpen, ADR 0644).
    pub(crate) fn ask_camera(&self) -> Option<Result<(), desk_sys::Error>> {
        let tracker = self.hands.tracker.as_ref()?;
        Some(tracker.request_access().map(drop))
    }

    pub(crate) fn hands_start(&self, caller: &str, params: HandsStartParams) -> Answer {
        runtime_only(caller)?;
        let tracker = self.hands.tracker.clone().ok_or_else(|| {
            let none = "this computer has no hand tracker".to_owned();
            error(ErrorCode::Unsupported, none)
        })?;
        // Before the OS asks: a grant opens nothing where no camera is connected.
        if !tracker.has_camera() {
            let none = "no camera is connected to this computer".to_owned();
            return Err(error(ErrorCode::NotFound, none));
        }
        if tracker.authorization() == Authorization::NotDetermined {
            tracker.request_access().map_err(sys_error)?;
        }
        let asked = params.fps.map_or(hands::DEFAULT_FPS, |fps| {
            u32::try_from(fps).unwrap_or(u32::MAX)
        });
        let fps = hands::fps(asked);
        // The slot stays locked until the tracking is stored, so an end that comes at once still
        // finds the tracking it clears.
        let mut slot = lock(&self.hands.tracking);
        if let Some(running) = slot.as_ref() {
            return json(HandsStartResult {
                fps: u64::from(running.fps),
            });
        }
        let key = next_key();
        let frames = self.events().clone();
        let ends = Ender {
            key,
            events: self.events().clone(),
            slot: Arc::downgrade(&self.hands.tracking),
        };
        let tracking = tracker
            .start(
                fps,
                Box::new(move |frame| publish_frame(&frames, frame)),
                Box::new(move |end| ends.end(end)),
            )
            .map_err(sys_error)?;
        *slot = Some(Running { key, fps, tracking });
        json(HandsStartResult {
            fps: u64::from(fps),
        })
    }

    pub(crate) fn hands_stop(&self, caller: &str, _params: HandsStopParams) -> Answer {
        runtime_only(caller)?;
        let running = lock(&self.hands.tracking).take();
        if let Some(running) = running {
            running.tracking.stop();
        }
        json(HandsStopResult {})
    }

    pub(crate) fn hands_pointer(&self, caller: &str, params: HandsPointerParams) -> Answer {
        runtime_only(caller)?;
        let computer = self.computer.computer()?;
        if self.computer.stop_flag().is_raised() {
            let stopped = "the computer stop is raised; resume it to act with your hands";
            return Err(error(ErrorCode::PermissionDenied, stopped.to_owned()));
        }
        let permissions = computer.permissions().map_err(computer_error)?;
        if !permissions.accessibility {
            let missing = "grant endue Accessibility in System Settings to move the pointer";
            return Err(error(ErrorCode::PermissionDenied, missing.to_owned()));
        }
        let main = computer
            .displays()
            .map_err(computer_error)?
            .into_iter()
            .find(|display| display.main)
            .ok_or_else(|| error(ErrorCode::Unsupported, "no main display".to_owned()))?;
        let at = Point {
            x: main.bounds.x + params.x.clamp(0.0, 1.0) * main.bounds.width,
            y: main.bounds.y + params.y.clamp(0.0, 1.0) * main.bounds.height,
        };
        let mut pointer = lock(&self.hands.pointer);
        let pointer = pointer.get_or_insert_with(|| {
            let (per_second, burst) = POINTER_RATE;
            let control = Control::new(computer, |_: &Action| Verdict::Allow)
                .with_stop(self.computer.stop_flag().clone())
                .with_rate(RateLimit::new(per_second, burst));
            Pointer {
                control: Arc::new(control),
                pressed: None,
                clicked: None,
            }
        });
        let now = Instant::now();
        let clicked = match params.act {
            HandsPointerAct::Move => pointer.clicked,
            _ => pointer.clicked.take(),
        };
        let mouse = match params.act {
            HandsPointerAct::Move => Mouse::Move { to: at },
            HandsPointerAct::Press => {
                pointer.pressed = Some(at);
                Mouse::Move { to: at }
            }
            HandsPointerAct::Release => match pointer.pressed.take() {
                Some(from) => Mouse::Drag { from, to: at },
                None => Mouse::Move { to: at },
            },
            HandsPointerAct::Click => {
                pointer.clicked = Some((at, now));
                click(at, Button::Left, 1)
            }
            HandsPointerAct::Double => {
                if let Some(first) = first_press(clicked, now) {
                    pointer
                        .control
                        .second_click(first)
                        .map_err(computer_error)?;
                    self.hands.marks.hand(first);
                    return json(HandsPointerResult {});
                }
                click(at, Button::Left, 2)
            }
            HandsPointerAct::Secondary => click(at, Button::Right, 1),
            HandsPointerAct::Scroll => {
                let lines = params.lines.unwrap_or(0).clamp(-50, 50);
                let dy = i32::try_from(lines).unwrap_or(0);
                Mouse::Scroll {
                    at: Some(at),
                    dx: 0,
                    dy,
                }
            }
        };
        pointer.control.mouse(mouse).map_err(computer_error)?;
        self.hands.marks.hand(at);
        json(HandsPointerResult {})
    }
}

/// Where a double click's first press was already made: at the last click, when it was just now.
fn first_press(clicked: Option<(Point, Instant)>, now: Instant) -> Option<Point> {
    let (at, when) = clicked?;
    (now.saturating_duration_since(when) <= AGAIN).then_some(at)
}

fn click(at: Point, button: Button, count: u8) -> Mouse {
    Mouse::Click { at, button, count }
}

fn runtime_only(caller: &str) -> Result<(), desk_bridge::BridgeError> {
    if caller == RUNTIME {
        return Ok(());
    }
    let only = "only the desk itself tracks hands and acts for them";
    Err(error(ErrorCode::Forbidden, only.to_owned()))
}

fn computer_error(e: desk_computer::Error) -> desk_bridge::BridgeError {
    sys_error(e)
}

/// A key for each tracking, so an end that comes late clears only its own.
fn next_key() -> u64 {
    use std::sync::atomic::{AtomicU64, Ordering};
    static NEXT: AtomicU64 = AtomicU64::new(1);
    NEXT.fetch_add(1, Ordering::Relaxed)
}

fn publish_frame(events: &EventBus, frame: Frame) {
    let at = u64::try_from(frame.at.as_millis()).unwrap_or(u64::MAX);
    let aspect = frame.aspect.clamp(0.1, 10.0);
    let hands = frame.hands.into_iter().map(hand).collect();
    let event = HandsFrameEvent {
        event: Default::default(),
        data: HandsFrameData { at, aspect, hands },
    };
    events.publish_to(vec![RUNTIME.to_owned()], BridgeEvent::HandsFrame(event));
}

fn hand(hand: hands::Hand) -> BridgeHand {
    let side = match hand.side {
        Side::Left => HandSide::Left,
        Side::Right => HandSide::Right,
        Side::Unknown => HandSide::Unknown,
    };
    let unit = |v: f64| v.clamp(0.0, 1.0);
    let points = hand
        .points
        .iter()
        .map(|p| HandPoint {
            x: unit(p.x),
            y: unit(p.y),
            c: unit(p.c),
        })
        .collect();
    BridgeHand {
        side,
        score: unit(hand.score),
        points,
    }
}

/// Says once that a tracking ended, and clears it if it is still the one in force.
struct Ender {
    key: u64,
    events: EventBus,
    slot: Weak<Mutex<Option<Running>>>,
}

impl Ender {
    fn end(self, end: End) {
        if let Some(slot) = self.slot.upgrade() {
            let mut slot = lock(&slot);
            if slot.as_ref().is_some_and(|running| running.key == self.key) {
                // It ended by itself: dropping it stops nothing more.
                slot.take();
            }
        }
        let (reason, message) = match end {
            End::Stopped => (HandsEndReason::Stopped, None),
            End::Revoked => (HandsEndReason::Revoked, None),
            End::Device(why) => (HandsEndReason::Device, Some(why)),
        };
        let event = HandsEndedEvent {
            event: Default::default(),
            data: HandsEndedData { reason, message },
        };
        self.events
            .publish_to(vec![RUNTIME.to_owned()], BridgeEvent::HandsEnded(event));
    }
}

fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_double_click_takes_the_click_before_it_for_a_second_and_no_longer() {
        let (at, now) = (Point { x: 3.0, y: 4.0 }, Instant::now());
        assert_eq!(first_press(None, now), None);
        assert_eq!(first_press(Some((at, now)), now), Some(at));
        assert_eq!(first_press(Some((at, now)), now + AGAIN), Some(at));
        let late = now + AGAIN + Duration::from_millis(1);
        assert_eq!(first_press(Some((at, now)), late), None);
    }
}

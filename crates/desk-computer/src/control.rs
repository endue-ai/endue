//! The one way to act on the computer. An action is planned (and refused with `invalid_params`
//! before anyone is asked if it cannot run), shown to the guard, then queued: one action runs at a
//! time, and each of its events waits for the rate limit and checks the stop flag first. A key or
//! button an action pressed is released again if it stops half-way.

use std::sync::atomic::AtomicU64;
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::Duration;

use crate::ax::Element;
use crate::input::{Event, Mouse};
use crate::inside::Inside;
use crate::keys::Chord;
use crate::open::{check_document, check_opener};
use crate::pace::{Bucket, wait};
use crate::{Clock, Computer, Error, ErrorCode, Permit, Point, RateLimit, StopFlag, SystemClock};

mod action;
mod describe;
mod hands;
mod inside;
mod place;
mod press;
mod steps;

pub use action::{Action, Done, Guard, Verdict};
use hands::At;
pub use hands::{Hands, HandsState};
use inside::{Pointer, presses, without_keys};
pub use place::{Place, Stride};
use steps::{Step, plan, plan_second_click, track};

/// A `Computer` behind a guard, a stop flag and a rate limit. A clone shares all of it: the same queue,
/// stop, rate and hands, so what one posts the other never takes for the person's.
#[derive(Clone)]
pub struct Control {
    computer: Arc<dyn Computer>,
    guard: Arc<dyn Guard>,
    stop: StopFlag,
    clock: Arc<dyn Clock>,
    /// The queue: one action holds it at a time.
    bucket: Arc<Mutex<Bucket>>,
    /// Whether input waits for the person's hands (ADR 0784), when the last event that counts as input
    /// went out, how long ago the person's own last had come as one did, and how many events did.
    hands: Option<Hands>,
    out: Arc<Mutex<Option<Duration>>>,
    noted: Arc<Mutex<Option<(Duration, Duration)>>>,
    count: Arc<AtomicU64>,
    /// When the person last asked for something (ADR 0954).
    asked: Arc<Mutex<Option<Duration>>>,
    /// Where the act that runs has its hand (ADR 0925).
    place: Arc<Mutex<Place>>,
    /// Whether its mouse acts take the system's pointer (ADR 1015).
    pointer: Pointer,
}

impl Control {
    /// With the default `RateLimit`, the system clock and a stop flag of its own. There is no
    /// default guard: a caller that wants none passes `|_: &Action| Verdict::Allow`.
    pub fn new(computer: Arc<dyn Computer>, guard: impl Guard + 'static) -> Self {
        Self {
            computer,
            guard: Arc::new(guard),
            stop: StopFlag::new(),
            clock: Arc::new(SystemClock::new()),
            bucket: Arc::new(Mutex::new(Bucket::new(RateLimit::default()))),
            hands: None,
            out: Arc::new(Mutex::new(None)),
            noted: Arc::default(),
            count: Arc::default(),
            asked: Arc::new(Mutex::new(None)),
            place: Arc::default(),
            pointer: Pointer::default(),
        }
    }

    /// This control behind another guard.
    pub fn guarded(&self, guard: impl Guard + 'static) -> Self {
        Self {
            guard: Arc::new(guard),
            ..self.clone()
        }
    }

    /// Let the person's hands win (ADR 0784): an input event waits while their own keyboard or
    /// pointer input is newer than `hands.still`, and goes on once they let go.
    pub fn with_hands(mut self, hands: Hands) -> Self {
        self.hands = Some(hands);
        self
    }

    pub fn with_rate(self, limit: RateLimit) -> Self {
        *self.queue() = Bucket::new(limit);
        self
    }

    pub fn with_clock(mut self, clock: Arc<dyn Clock>) -> Self {
        self.clock = clock;
        self
    }

    /// Share a stop flag (the desk's emergency stop) instead of this control's own.
    pub fn with_stop(mut self, stop: StopFlag) -> Self {
        self.stop = stop;
        self
    }

    /// The computer, for reads: screenshots, windows, trees.
    pub fn computer(&self) -> &Arc<dyn Computer> {
        &self.computer
    }

    /// The flag that stops this control's input; raise it from anywhere.
    pub fn stop_flag(&self) -> StopFlag {
        self.stop.clone()
    }

    pub fn mouse(&self, mouse: Mouse) -> Result<Done, Error> {
        self.act(Action::Mouse(mouse))
    }

    pub fn key(&self, chord: Chord) -> Result<Done, Error> {
        self.act(Action::Key(chord))
    }

    pub fn text(&self, text: impl Into<String>) -> Result<Done, Error> {
        self.act(Action::Text(text.into()))
    }

    /// Run `action`: `invalid_params` if it cannot run, `cancelled` while the stop flag is raised
    /// (before it, or at any event of it), `permission_denied` when the guard refuses, else the
    /// computer's own errors. A failure part-way says how many events went out first.
    pub fn act(&self, action: Action) -> Result<Done, Error> {
        self.act_watching(action, &|_| Ok(()))
    }

    /// `act`, telling `watch` when an event waits for the person's hands and when it goes on; an
    /// error from `watch` ends the act there (ADR 0784).
    pub fn act_watching(
        &self,
        action: Action,
        watch: &dyn Fn(HandsState) -> Result<(), Error>,
    ) -> Result<Done, Error> {
        let steps = plan(&action)?;
        self.run(action, steps, watch)
    }

    /// The second press of a double click whose first press was a click just made at `at`: to the
    /// app there the two are one double click.
    pub fn second_click(&self, at: Point) -> Result<Done, Error> {
        let (action, steps) = plan_second_click(at)?;
        self.run(action, steps, &|_| Ok(()))
    }

    fn run(
        &self,
        action: Action,
        mut steps: Vec<Step>,
        watch: &dyn Fn(HandsState) -> Result<(), Error>,
    ) -> Result<Done, Error> {
        let what = describe::action(&action);
        self.check_stop(&what, 0, steps.len())?;
        if let Verdict::Refuse(reason) = self.guard.check(&action) {
            return Err(Error::new(
                ErrorCode::PermissionDenied,
                format!("{what}: refused: {reason}"),
            ));
        }
        let mut bucket = self.queue();
        self.begins();
        let mut inside = self
            .goes_inside(&action)
            .map_err(|e| Error::new(e.code, format!("{what}: {}", e.message)))?;
        if inside.is_some() {
            without_keys(&mut steps);
        }
        let total = steps.len();
        let waits = steps.iter().filter(|s| matches!(s, Step::Wait(_))).count();
        let presses = presses(&action);
        let permit = Permit::new();
        let (mut element, mut app, mut window) = (None, None, None);
        let mut unsure = false;
        let mut held: Vec<Event> = Vec::new();
        for (index, step) in steps.into_iter().enumerate() {
            let at = At {
                what: &what,
                index,
                total,
                holding: !held.is_empty(),
            };
            // The hands come last, so the person's input during the rate limit's wait counts.
            let result = self
                .check_stop(&what, index, total)
                .and_then(|()| {
                    bucket
                        .take(self.clock.as_ref(), &self.stop)
                        .map_err(|_| stopped(&what, index, total))
                })
                .and_then(|()| match (&step, &inside) {
                    (Step::Post(_), None) => self.yield_to_hands(&at, watch),
                    (Step::Post(_), Some(to)) if presses && index == 0 => {
                        self.makes_way(&to.window, &at, watch, &permit)
                    }
                    (Step::Post(Event::Down { .. }), Some(_)) => self.yield_to_typing(&at, watch),
                    _ => Ok(()),
                });
            let result = result.and_then(|()| match step {
                Step::Post(event) => {
                    self.sends(&event, &mut inside, &permit)?;
                    track(&mut held, event);
                    Ok(())
                }
                Step::Wait(time) => wait(self.clock.as_ref(), &self.stop, time)
                    .map_err(|_| stopped(&what, index, total)),
                Step::Perform(target, ax) => {
                    let done = press::perform(self.computer.as_ref(), &target, ax, &permit);
                    element = answered(done, &mut unsure)?;
                    Ok(())
                }
                Step::Set(target, setting) => {
                    let set = self.computer.set(&target, &setting, &permit);
                    element = answered(set, &mut unsure)?;
                    Ok(())
                }
                Step::Launch(launch) => {
                    app = Some(self.computer.launch(&launch, &permit)?);
                    Ok(())
                }
                Step::App(pid, op) => {
                    app = Some(self.computer.app(pid, op, &permit)?);
                    Ok(())
                }
                Step::Window(id, act) => {
                    window = self.computer.window(id, &act, &permit)?;
                    Ok(())
                }
                Step::Open(open) => {
                    // Again, now: the file may have changed while the card was up.
                    check_document(&open.file)?;
                    check_opener(&open.app)?;
                    app = Some(self.computer.open(&open, &permit)?);
                    Ok(())
                }
                Step::Visit(visit) => {
                    app = Some(self.computer.visit(&visit, &permit)?);
                    Ok(())
                }
            });
            if let Err(error) = result {
                self.release(held, &mut inside, &permit);
                return Err(part_way(error, index, total));
            }
        }
        drop(bucket);
        let events = total - waits;
        let mut summary = describe::done(&action, events, element.as_ref(), app.as_ref());
        if unsure {
            summary.push_str("; the app did not answer in time, so it may have done it");
        }
        Ok(Done {
            action,
            events: u32::try_from(events).unwrap_or(u32::MAX),
            summary,
            element,
            app,
            window,
            unsure,
        })
    }

    fn queue(&self) -> MutexGuard<'_, Bucket> {
        self.bucket.lock().unwrap_or_else(|e| e.into_inner())
    }

    fn check_stop(&self, what: &str, index: usize, total: usize) -> Result<(), Error> {
        if self.stop.is_raised() {
            return Err(stopped(what, index, total));
        }
        Ok(())
    }

    /// Release what an aborted action left pressed, newest first, past the stop flag and the rate
    /// limit; a release that fails is skipped.
    fn release(&self, held: Vec<Event>, inside: &mut Option<Inside>, permit: &Permit) {
        for press in held.iter().rev() {
            if let Some(release) = press.release() {
                let _ = self.sends(&release, inside, permit);
            }
        }
    }
}

/// What an AX act answered. An app that got it and did not answer in time may have done it (a press
/// that opens a dialog answers only once the dialog closes), so it is no failure: `unsure`.
fn answered(reached: Result<Element, Error>, unsure: &mut bool) -> Result<Option<Element>, Error> {
    match reached {
        Ok(element) => Ok(Some(element)),
        Err(error) if error.code == ErrorCode::Timeout => {
            *unsure = true;
            Ok(None)
        }
        Err(error) => Err(error),
    }
}

fn stopped(what: &str, index: usize, total: usize) -> Error {
    let message = if index == 0 {
        format!("{what}: stopped before it started")
    } else {
        format!("{what}: stopped after {index} of {total} events")
    };
    Error::new(ErrorCode::Cancelled, message)
}

fn part_way(error: Error, index: usize, total: usize) -> Error {
    if index == 0 || error.code == ErrorCode::Cancelled {
        return error;
    }
    Error::new(
        error.code,
        format!("after {index} of {total} events: {}", error.message),
    )
}

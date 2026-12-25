//! Watching the person do a task once (ADR 0851): computer.watch.start and .stop, and the banner's
//! Done. While a watch runs, a thread of its own looks at the computer every `LOOK`, through
//! reads that need only Accessibility: the app in front, its focused element (a secure field's
//! value dropped as it is read), the presses of the pointer's button the OS counts and, at a new
//! one, the element under the pointer and the app whose window holds it. No key is read and no
//! input tap is made, so no Input Monitoring is asked (against ADR 0784's rule of no input tap).
//! `desk_computer::watch::Watcher` writes the looks as steps. The banner says Eris watches the
//! whole time (`computer.activity` `watching`, then `watched`); a kept watch is told to the
//! runtime as `computer.watched`, for the card that shows its steps. The stop of computer use
//! ends a watch, and so does `MOST` without a word.

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::thread::JoinHandle;
use std::time::{Duration, Instant};

use desk_bridge::{
    BridgeEvent, ComputerActivityData, ComputerActivityState, ComputerWatchStartParams,
    ComputerWatchStartResult, ComputerWatchStopParams, ComputerWatched, ComputerWatchedEvent,
    ErrorCode, Permission,
};
use desk_computer::ax::{Budget, Element, ElementRef};
use desk_computer::watch::{Look, Watcher};
use desk_computer::{Computer, StopFlag};

use super::trail::{bridge_step, desk_only};
use super::{app_at, told};
use crate::handler::{Answer, Core, error, json, sys_error};
use crate::perm::Target;

/// How often a watch looks.
const LOOK: Duration = Duration::from_millis(120);
/// A watch nobody ends stops looking after this long.
const MOST: Duration = Duration::from_secs(30 * 60);
/// Whose act the banner shows a watch as, and who the banner's Done calls as.
const ERIS: &str = "eris";
const SHELL: &str = "core";
/// The runtime, which alone hears what a watch saw.
const RUNTIME: &str = "desk";

/// The watch that runs, if one does.
#[derive(Default)]
pub(crate) struct Watching {
    running: Mutex<Option<Running>>,
}

struct Running {
    stop: Arc<AtomicBool>,
    thread: JoinHandle<Watcher>,
    started: Instant,
}

impl Watching {
    fn take(&self) -> Option<Running> {
        self.running
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .take()
    }

    /// Whether a watch is looking now.
    pub(crate) fn on(&self) -> bool {
        let running = self.running.lock().unwrap_or_else(|e| e.into_inner());
        running.as_ref().is_some_and(|r| !r.thread.is_finished())
    }
}

/// `element` with a secure field's value dropped as it is read: it is never held.
fn private(mut element: Element) -> Element {
    if element.is_secure() {
        element.value = None;
    }
    element
}

/// The element at `path` of `pid`, read again.
fn read_again(computer: &dyn Computer, pid: i32, path: &[u32]) -> Option<Element> {
    let tree = computer
        .tree(
            &ElementRef::new(pid, path.to_vec()),
            Budget::new(0, 1).bare(),
        )
        .ok()?;
    let mut element = tree.root.element;
    element.path = path.to_vec();
    Some(private(element))
}

/// What is under the pointer after a press: the app whose window is there, and the element.
fn under_pointer(computer: &dyn Computer) -> Option<(desk_computer::apps::App, Element)> {
    let at = computer.pointer_position().ok()?;
    let element = computer.element_at(at).ok()?;
    let app = app_at(computer, at).ok().flatten()?;
    Some((app, private(element)))
}

/// One look; `presses` and `held` carry the count of presses and the focused element over.
fn look_once(
    computer: &dyn Computer,
    presses: &mut u64,
    held: &mut Option<(i32, Vec<u32>)>,
) -> Look {
    let front = computer.front_app().ok().flatten();
    let count = computer.presses().unwrap_or(*presses);
    let pressed = (count > *presses)
        .then(|| under_pointer(computer))
        .flatten();
    *presses = count;
    let focus = computer.focused().ok().and_then(|focus| {
        let pid = focus.app.pid;
        focus.element.map(|element| (pid, private(element)))
    });
    let now = focus.as_ref().map(|(pid, e)| (*pid, e.path.clone()));
    let again = match held.as_ref() {
        Some((pid, path)) if now.as_ref() != Some(&(*pid, path.clone())) => {
            read_again(computer, *pid, path)
        }
        _ => None,
    };
    *held = now;
    Look {
        front,
        focus: focus.map(|(_, element)| element),
        presses: count,
        pressed,
        again,
    }
}

/// Look until told to stop, the computer's stop is raised, or `MOST` has gone by.
fn watch(computer: Arc<dyn Computer>, stop: Arc<AtomicBool>, halt: StopFlag, desk: i32) -> Watcher {
    let mut watcher = Watcher::new(desk);
    let mut presses = computer.presses().unwrap_or(0);
    let mut held = None;
    let started = Instant::now();
    loop {
        watcher.look(look_once(computer.as_ref(), &mut presses, &mut held));
        if stop.load(Ordering::Acquire) || halt.is_raised() || started.elapsed() >= MOST {
            return watcher;
        }
        std::thread::sleep(LOOK);
    }
}

impl Core {
    /// computer.watch.start: begin watching the person, or go on with the watch that runs.
    pub(crate) fn computer_watch_start(
        &self,
        caller: &str,
        params: ComputerWatchStartParams,
    ) -> Answer {
        let see = Permission::ComputerSee(params.scope);
        desk_only(caller, &see, "computer.watch.start")?;
        self.check(caller, &see, &Target::None)?;
        let computer = self.computer.computer()?;
        if self.computer_stopped() {
            let stopped = "computer use is stopped: resume it before Eris watches";
            return Err(error(ErrorCode::Cancelled, stopped.to_owned()));
        }
        // Where the OS cannot count presses, a watch would miss every button: unsupported.
        computer.presses().map_err(sys_error)?;
        let watching = self.computer.watching();
        let mut running = watching.running.lock().unwrap_or_else(|e| e.into_inner());
        if running.as_ref().is_some_and(|r| !r.thread.is_finished()) {
            return json(ComputerWatchStartResult { watching: true });
        }
        let stop = Arc::new(AtomicBool::new(false));
        let (flag, halt) = (Arc::clone(&stop), self.computer.stop_flag().clone());
        // A pid past i32 is no process the OS gives an app: such a desk is no app's pid.
        let desk = i32::try_from(std::process::id()).unwrap_or(-1);
        let thread = std::thread::Builder::new()
            .name("desk-watch".to_owned())
            .spawn(move || watch(computer, flag, halt, desk))
            .map_err(|e| error(ErrorCode::Internal, format!("no thread to watch on: {e}")))?;
        *running = Some(Running {
            stop,
            thread,
            started: Instant::now(),
        });
        drop(running);
        self.activity(ComputerActivityData {
            agent: Some(ERIS.to_owned()),
            ..told(ComputerActivityState::Watching, caller)
        });
        json(ComputerWatchStartResult { watching: true })
    }

    /// computer.watch.stop: what the watch saw, told to the runtime when it is kept.
    pub(crate) fn computer_watch_stop(
        &self,
        caller: &str,
        params: ComputerWatchStopParams,
    ) -> Answer {
        let see = Permission::ComputerSee(params.scope);
        desk_only(caller, &see, "computer.watch.stop")?;
        self.check(caller, &see, &Target::None)?;
        json(self.watch_end(caller, params.keep != Some(false)))
    }

    /// The banner's Done (ADR 0851): the watch ends kept, as "done" said to Eris ends it.
    pub fn watch_done(&self) {
        self.watch_end(SHELL, true);
    }

    /// Whether Eris watches the person now: the banner stays up.
    pub fn computer_watching(&self) -> bool {
        self.computer.watching().on()
    }

    fn watch_end(&self, caller: &str, keep: bool) -> ComputerWatched {
        let Some(running) = self.computer.watching().take() else {
            return ComputerWatched {
                steps: Vec::new(),
                left: 0,
                seconds: 0,
            };
        };
        running.stop.store(true, Ordering::Release);
        let seconds = running.started.elapsed().as_secs();
        let seen = running.thread.join().ok();
        self.activity(ComputerActivityData {
            agent: Some(ERIS.to_owned()),
            ..told(ComputerActivityState::Watched, caller)
        });
        let (steps, left) = match (keep, seen) {
            (true, Some(watcher)) => watcher.finish(),
            _ => (Vec::new(), 0),
        };
        let watched = ComputerWatched {
            steps: steps.iter().map(bridge_step).collect(),
            left: u64::from(left),
            seconds,
        };
        if keep {
            let event = ComputerWatchedEvent {
                event: Default::default(),
                data: watched.clone(),
            };
            self.events().publish_to(
                vec![RUNTIME.to_owned()],
                BridgeEvent::ComputerWatched(event),
            );
        }
        watched
    }
}

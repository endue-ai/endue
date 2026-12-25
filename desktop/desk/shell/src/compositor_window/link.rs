//! The display link from the window's view (#899, ADR 0418). It tells each refresh of the display
//! the window is on, which the beat keeps to (`beat.rs`), and follows the window to another display
//! by itself. It decides nothing else: the main thread lays each frame out, on its own wake-ups
//! (ADR 0235). While a frame trace runs, each refresh is in it too (`refresh { at, next }`: the
//! display refreshed at `at`, and next at `next`).
//!
//! It runs on a thread of its own, so the main thread wakes no more for it, and only in a run of
//! frames: `AWAKE` after the last one the link pauses and its thread sleeps until the next run, so a
//! desk at rest has nothing more that wakes, and a caret's blink wakes nothing (`RUN`). macOS alone
//! has one, from 14 on. Off screen and elsewhere nothing is told.

// Only macOS has a link that tells.
#![cfg_attr(not(target_os = "macos"), allow(dead_code))]

use std::sync::{Arc, Condvar, Mutex, MutexGuard};
use std::thread::JoinHandle;
use std::time::{Duration, Instant};

use winit::window::Window;

use super::beat::{Beat, Refresh, Told};

/// A frame less than this many frames after the last one is of the same run.
const RUN: u32 = 3;
/// How long after a run's last frame the link still tells.
const AWAKE: Duration = Duration::from_millis(100);

/// What the window and the link's thread share.
#[derive(Default)]
struct Heard {
    state: Mutex<State>,
    wake: Condvar,
}

#[derive(Default)]
struct State {
    told: Told,
    /// When the link may pause.
    until: Option<Instant>,
    /// The window goes.
    stop: bool,
}

impl Heard {
    fn lock(&self) -> MutexGuard<'_, State> {
        self.state.lock().unwrap_or_else(|e| e.into_inner())
    }

    /// A refresh of the display.
    fn tell(&self, refresh: Refresh) {
        self.lock().told.tell(refresh);
    }

    /// A run of frames goes on at `now`: the link tells for a while.
    fn drawing(&self, now: Instant) {
        self.lock().until = Some(now + AWAKE);
        self.wake.notify_all();
    }

    /// Whether the link tells at `now`.
    fn wanted(&self, now: Instant) -> bool {
        let state = self.lock();
        !state.stop && state.until.is_some_and(|until| now < until)
    }

    /// Sleep until a run of frames is drawn; `false` once the window goes.
    fn wait(&self) -> bool {
        let mut state = self.lock();
        while !state.stop && state.until.is_none_or(|until| Instant::now() >= until) {
            state = self.wake.wait(state).unwrap_or_else(|e| e.into_inner());
        }
        !state.stop
    }

    /// No refresh is told any more: those told say less of the display's every moment.
    fn end(&self) {
        self.lock().told = Told::default();
    }

    fn stop(&self) {
        self.lock().stop = true;
        self.wake.notify_all();
    }
}

/// The window's side of its display link, if it has one. The link's thread ends with it, so the
/// link, which is of the window's view, is gone before the window goes.
pub(super) struct Link {
    heard: Option<Arc<Heard>>,
    thread: Option<JoinHandle<()>>,
}

impl Link {
    /// No link: nothing is told.
    pub fn none() -> Link {
        let (heard, thread) = (None, None);
        Link { heard, thread }
    }

    /// A link with no thread, which tells what `heard` is told.
    #[cfg(test)]
    fn of(heard: Arc<Heard>) -> Link {
        Link {
            heard: Some(heard),
            thread: None,
        }
    }

    /// The link of the display `window` is on, where the platform has one.
    pub fn start(window: &Window) -> Link {
        let heard = Arc::new(Heard::default());
        let thread = start(window, Arc::clone(&heard));
        Link {
            heard: thread.is_some().then_some(heard),
            thread,
        }
    }

    /// A frame is drawn at `now`, frames being about `every` apart, and the one before was on
    /// `last`: in a run of them the link tells the refreshes.
    pub fn frame(&self, last: Instant, now: Instant, every: Duration) {
        let run = now.saturating_duration_since(last) < every * RUN;
        if let Some(heard) = self.heard.as_ref().filter(|_| run) {
            heard.drawing(now);
        }
    }

    /// The beat of frames about `every` apart on the refreshes told, if any.
    pub fn beat(&self, every: Duration) -> Option<Beat> {
        self.heard.as_ref()?.lock().told.beat(every)
    }

    /// Whether the refreshes came at another interval since this was last asked.
    pub fn changed(&self) -> bool {
        let heard = self.heard.as_ref();
        heard.is_some_and(|heard| heard.lock().told.changed())
    }
}

impl Drop for Link {
    fn drop(&mut self) {
        if let Some(heard) = &self.heard {
            heard.stop();
        }
        if let Some(thread) = self.thread.take() {
            drop(thread.join());
        }
    }
}

#[cfg(target_os = "macos")]
pub(super) use mac::instant;
#[cfg(target_os = "macos")]
use mac::start;

#[cfg(not(target_os = "macos"))]
fn start(_window: &Window, _heard: Arc<Heard>) -> Option<JoinHandle<()>> {
    None
}

#[cfg(target_os = "macos")]
#[allow(unsafe_code)]
mod mac {
    use std::sync::{Arc, OnceLock};
    use std::thread::JoinHandle;
    use std::time::{Duration, Instant};

    use desk_boot::report::Channel;
    use objc2::rc::{Allocated, Retained, autoreleasepool};
    use objc2::runtime::{NSObject, NSObjectProtocol};
    use objc2::{AnyThread, DefinedClass, define_class, msg_send, sel};
    use objc2_foundation::{NSDate, NSDefaultRunLoopMode, NSRunLoop};
    use objc2_quartz_core::{CACurrentMediaTime, CADisplayLink};
    use serde_json::json;
    use winit::window::Window;

    use super::{AWAKE, Heard, Refresh};
    use crate::frame_trace;

    /// `seconds` of the host's clock, which Metal and display links count on. It is `Instant`'s
    /// clock too, counted from elsewhere: how far apart the two are is read once, from the closest
    /// of a few pairs of reads, since the thread may be put aside between the two of one.
    pub fn instant(seconds: f64) -> Option<Instant> {
        static READ: OnceLock<Option<(f64, Instant)>> = OnceLock::new();
        let read = || {
            let from = CACurrentMediaTime();
            let at = Instant::now();
            let took = CACurrentMediaTime() - from;
            (took, from + took / 2.0, at)
        };
        let closest = || {
            let pairs = std::iter::repeat_with(read).take(16);
            let pair = pairs.min_by(|a, b| a.0.total_cmp(&b.0))?;
            Some((pair.1, pair.2))
        };
        let (host, at) = (*READ.get_or_init(closest))?;
        let by = Duration::try_from_secs_f64((seconds - host).abs()).ok()?;
        if seconds < host {
            at.checked_sub(by)
        } else {
            at.checked_add(by)
        }
    }

    define_class!(
        // SAFETY: `NSObject` asks nothing of a subclass, and this one has nothing to drop but what
        // it holds.
        /// What a display link tells.
        #[unsafe(super(NSObject))]
        #[name = "EndueDeskRefreshes"]
        #[ivars = Arc<Heard>]
        struct Refreshes;

        unsafe impl NSObjectProtocol for Refreshes {}

        impl Refreshes {
            #[unsafe(method(refresh:))]
            fn refresh(&self, link: &CADisplayLink) {
                let at = instant(link.timestamp());
                let next = instant(link.targetTimestamp());
                if frame_trace::on() {
                    let traced = |when: Option<Instant>| when.and_then(frame_trace::at);
                    let fields = json!({ "at": traced(at), "next": traced(next) });
                    frame_trace::line("refresh", fields);
                }
                let told = at.zip(next).and_then(|(at, next)| {
                    Refresh::new(next, next.checked_duration_since(at)?)
                });
                if let Some(refresh) = told {
                    self.ivars().tell(refresh);
                }
            }
        }
    );

    impl Refreshes {
        fn new(heard: Arc<Heard>) -> Retained<Refreshes> {
            let made: Allocated<Refreshes> = Refreshes::alloc();
            let made = made.set_ivars(heard);
            // SAFETY: `init` is `NSObject`'s, which takes nothing.
            unsafe { msg_send![super(made), init] }
        }
    }

    /// A display link, on its way to the thread it runs on.
    struct Made(Retained<CADisplayLink>);

    // SAFETY: the link is made on the main thread and then used by one other, which alone has it.
    unsafe impl Send for Made {}

    /// Start `window`'s display link, telling `heard`: the thread it runs on, if there is one.
    /// macOS 13 has no display link for a view.
    pub fn start(window: &Window, heard: Arc<Heard>) -> Option<JoinHandle<()>> {
        let view = crate::float::mac::ns_window(window)?.contentView()?;
        let made = sel!(displayLinkWithTarget:selector:);
        if !view.respondsToSelector(made) {
            return None;
        }
        let target = Refreshes::new(Arc::clone(&heard));
        // SAFETY: `refresh:` is a method of `Refreshes` that takes the link.
        let link = Made(unsafe { view.displayLinkWithTarget_selector(&target, sel!(refresh:)) });
        let named = std::thread::Builder::new().name("desk-refreshes".to_owned());
        named
            .spawn(move || run(link, &heard))
            .map_err(|why| {
                Channel::Compositor
                    .warn(format!(
                        "no display link ({why}): the desk keeps its own beat"
                    ))
                    .say()
            })
            .ok()
    }

    /// Run `link` in runs of frames, until the window goes.
    fn run(link: Made, heard: &Heard) {
        let Made(link) = link;
        let here = NSRunLoop::currentRunLoop();
        // SAFETY: this thread's own run loop, in the one mode it runs in.
        unsafe { link.addToRunLoop_forMode(&here, NSDefaultRunLoopMode) };
        link.setPaused(true);
        while heard.wait() {
            link.setPaused(false);
            while heard.wanted(Instant::now()) {
                // It comes back after each refresh told, or with none after `AWAKE`.
                let ran = autoreleasepool(|_| {
                    let until = NSDate::dateWithTimeIntervalSinceNow(AWAKE.as_secs_f64());
                    // SAFETY: a mode every run loop has.
                    here.runMode_beforeDate(unsafe { NSDefaultRunLoopMode }, &until)
                });
                if !ran {
                    Channel::Compositor
                        .warn("the display link cannot run: the desk keeps its own beat")
                        .say();
                    link.invalidate();
                    heard.end();
                    return;
                }
            }
            link.setPaused(true);
        }
        link.invalidate();
    }
}

#[cfg(test)]
#[path = "link_tests.rs"]
mod tests;

//! The display link from the window's view (#899, ADR 0418). It tells each refresh of the display
//! the window is on, which the beat keeps to (`beat.rs`), and follows the window to another display
//! by itself. It decides nothing else: the main thread lays each frame out, on its own wake-ups
//! (ADR 0235). While a frame trace runs, each refresh is in it too (`refresh { at, next }`: the
//! display refreshed at `at`, and next at `next`).
//!
//! It runs on a thread of its own, so the main thread wakes no more for it, and only while frames
//! are drawn: `AWAKE` after the last one the link pauses and its thread sleeps until the next, so a
//! desk at rest has nothing more that wakes. macOS alone has one, from 14 on. Off screen and
//! elsewhere nothing is told.

use std::sync::{Arc, Condvar, Mutex, MutexGuard};
use std::time::{Duration, Instant};

use winit::window::Window;

use super::beat::{Beat, Refresh, Told};

/// How long after a frame the link still tells.
const AWAKE: Duration = Duration::from_millis(500);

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
    /// The window is gone.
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

    /// A frame is drawn at `now`: the link tells for a while.
    fn drawing(&self, now: Instant) {
        self.lock().until = Some(now + AWAKE);
        self.wake.notify_all();
    }

    /// Whether the link tells at `now`.
    fn wanted(&self, now: Instant) -> bool {
        let state = self.lock();
        !state.stop && state.until.is_some_and(|until| now < until)
    }

    /// Sleep until a frame is drawn; `false` once the window is gone.
    fn wait(&self) -> bool {
        let mut state = self.lock();
        while !state.stop && state.until.is_none_or(|until| Instant::now() >= until) {
            state = self.wake.wait(state).unwrap_or_else(|e| e.into_inner());
        }
        !state.stop
    }

    fn stop(&self) {
        self.lock().stop = true;
        self.wake.notify_all();
    }
}

/// The window's side of its display link, if it has one; the link goes with it.
pub(super) struct Link(Option<Arc<Heard>>);

impl Link {
    /// No link: nothing is told.
    pub fn none() -> Link {
        Link(None)
    }

    fn of(heard: Arc<Heard>) -> Link {
        Link(Some(heard))
    }

    /// The link of the display `window` is on, where the platform has one.
    pub fn start(window: &Window) -> Link {
        let heard = Arc::new(Heard::default());
        if start(window, Arc::clone(&heard)) {
            Link::of(heard)
        } else {
            Link::none()
        }
    }

    /// A frame is drawn at `now`: the link tells the refreshes for a while.
    pub fn drawing(&self, now: Instant) {
        if let Some(heard) = &self.0 {
            heard.drawing(now);
        }
    }

    /// The beat of frames about `every` apart on the refreshes told, if any.
    pub fn beat(&self, every: Duration) -> Option<Beat> {
        self.0.as_ref()?.lock().told.beat(every)
    }

    /// Whether the refreshes came at another interval since this was last asked.
    pub fn changed(&self) -> bool {
        self.0.as_ref().is_some_and(|h| h.lock().told.changed())
    }
}

impl Drop for Link {
    fn drop(&mut self) {
        if let Some(heard) = &self.0 {
            heard.stop();
        }
    }
}

#[cfg(target_os = "macos")]
pub(super) use mac::instant;
#[cfg(target_os = "macos")]
use mac::start;

#[cfg(not(target_os = "macos"))]
fn start(_window: &Window, _heard: Arc<Heard>) -> bool {
    false
}

#[cfg(target_os = "macos")]
#[allow(unsafe_code)]
mod mac {
    use std::sync::{Arc, OnceLock};
    use std::time::{Duration, Instant};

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

    /// Start `window`'s display link on a thread of its own, telling `heard`; whether there is one.
    /// macOS 13 has no display link for a view.
    pub fn start(window: &Window, heard: Arc<Heard>) -> bool {
        let view = crate::float::mac::ns_window(window).and_then(|ns| ns.contentView());
        let made = sel!(displayLinkWithTarget:selector:);
        let Some(view) = view.filter(|view| view.respondsToSelector(made)) else {
            return false;
        };
        let target = Refreshes::new(Arc::clone(&heard));
        // SAFETY: `refresh:` is a method of `Refreshes` that takes the link.
        let link = Made(unsafe { view.displayLinkWithTarget_selector(&target, sel!(refresh:)) });
        let named = std::thread::Builder::new().name("desk-refreshes".to_owned());
        let spawned = named.spawn(move || run(link, &heard));
        if let Err(why) = &spawned {
            eprintln!("endue: no display link ({why}): the desk keeps a beat of its own");
        }
        spawned.is_ok()
    }

    /// Run `link` while frames are drawn, until the window is gone.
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
                    eprintln!("endue: the display link cannot run: no refresh is told");
                    link.invalidate();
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

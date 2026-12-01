//! What a panic in a method CEF calls costs (`contained.rs`): its page, or the process. The process
//! ends, as it does for any such panic without this,
//!
//! - where a method has no safe answer (`answers.rs`),
//! - when dealing with a panic panics too,
//! - and at the third panic of one method within ten seconds, whatever pages it was for. Both
//!   numbers are choices and not measurements (ADR 0429).
//!
//! Only the browser process has a guard. In any other, a panic ends that process.

use std::collections::{BTreeSet, HashMap};
use std::panic::{AssertUnwindSafe, catch_unwind};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, MutexGuard, OnceLock};
use std::time::{Duration, Instant};

use cef::*;
use desk_boot::report::{self, Channel, reports};

use super::Owner;
use super::fault::Faults;
use crate::web_host::{WeakHost, WebHost};

/// The panic of one method that ends the process, counted within `WITHIN`.
const LAST: usize = 3;
const WITHIN: Duration = Duration::from_secs(10);

/// What is left to do for a page that failed.
pub(crate) type Job = Box<dyn FnOnce() + Send>;

/// The panics so far, the pages that failed and whom to tell.
pub(crate) struct Guard {
    /// Ends the process.
    end: fn(&str) -> !,
    /// Runs a job on CEF's UI thread, later.
    post: fn(Job),
    /// When each method panicked lately.
    panics: Mutex<HashMap<&'static str, Vec<Instant>>>,
    /// The browsers that failed and have not closed yet.
    failed: Mutex<BTreeSet<i32>>,
    any_failed: AtomicBool,
    /// The host of the desk's pages.
    host: Mutex<Option<WeakHost>>,
    pub faults: Faults,
}

static GUARD: OnceLock<Guard> = OnceLock::new();

/// This is the browser process: a panic costs a page from now on.
pub(crate) fn begin() {
    GUARD.get_or_init(|| Guard::new(end_process, on_ui_thread));
}

/// `host` has the desk's pages.
pub(crate) fn hosted(host: &WebHost) {
    if let Some(guard) = now() {
        *held(&guard.host) = Some(host.downgrade());
    }
}

/// The guard, in the browser process. A test has one of its own (`tests_guard`).
pub(super) fn now() -> Option<&'static Guard> {
    #[cfg(test)]
    {
        if let Some(guard) = TESTS.get() {
            return Some(guard);
        }
    }
    GUARD.get()
}

/// End the process: `why` is what the desk says last.
pub(super) fn end(why: &str) -> ! {
    match now() {
        Some(guard) => (guard.end)(why),
        None => end_process(why),
    }
}

/// A panic that reaches the C boundary ends the process the same way (`abort`).
fn end_process(why: &str) -> ! {
    Channel::Shell
        .error(format!("{why}; the process ends"))
        .fatal()
        .say();
    reports().flush(report::END);
    std::process::abort()
}

/// The method `at` panicked. Its page fails, or the process ends.
pub(super) fn panicked(at: &'static str, owner: impl FnOnce() -> Owner) {
    let Some(guard) = now() else {
        end_process(&format!("{at} panicked"));
    };
    guard.deal(|| guard.heard(at, owner(), Instant::now()));
}

impl Guard {
    pub fn new(end: fn(&str) -> !, post: fn(Job)) -> Guard {
        Guard {
            end,
            post,
            panics: Mutex::default(),
            failed: Mutex::default(),
            any_failed: AtomicBool::new(false),
            host: Mutex::default(),
            faults: Faults::default(),
        }
    }

    /// Run `work`, which deals with a panic: the process ends if it says why, or panics itself.
    fn deal(&self, work: impl FnOnce() -> Result<(), String>) {
        let why = match catch_unwind(AssertUnwindSafe(work)) {
            Ok(Ok(())) => return,
            Ok(Err(why)) => why,
            Err(payload) => {
                std::mem::forget(payload);
                "dealing with a panic panicked too".to_owned()
            }
        };
        (self.end)(&why)
    }

    /// The method `at` panicked at `now`, for `owner`: why the process ends, if it does.
    fn heard(&'static self, at: &'static str, owner: Owner, now: Instant) -> Result<(), String> {
        let id = owner.id();
        let whose = id.map_or_else(String::new, |id| format!(" for browser {id}"));
        let said = Channel::Shell.error(format!("{at} panicked{whose}"));
        said.about("callback", at).say();
        if self.last(at, now) {
            return Err(format!("{at} panicked {LAST} times within {WITHIN:?}"));
        }
        // Its other methods stop at once where its host can be asked now, or with the job below.
        if let (Some(id), Some(host)) = (id, self.host())
            && host.shows(id)
        {
            self.fail(id);
        }
        (self.post)(Box::new(move || {
            self.deal(|| {
                self.recover(at, &owner);
                Ok(())
            });
        }));
        Ok(())
    }

    /// Whether the panic of `at` at `now` is its last: the third within ten seconds.
    pub(super) fn last(&self, at: &'static str, now: Instant) -> bool {
        let mut panics = held(&self.panics);
        let times = panics.entry(at).or_default();
        times.retain(|then| now.saturating_duration_since(*then) < WITHIN);
        times.push(now);
        times.len() >= LAST
    }

    /// Close the page of `owner`, if it is one, in its host's own way (`web_host/failed.rs`).
    fn recover(&self, at: &str, owner: &Owner) {
        let (Some(host), Some(browser)) = (self.host(), &owner.browser) else {
            return;
        };
        // Only this one is called before its host has the browser (`Owner::surface`).
        let made = at.ends_with("::on_after_created");
        let made_for = owner.surface.clone().filter(|_| made);
        let Some(page) = host.page_of(browser.identifier(), made_for) else {
            return;
        };
        // One that closed by now never says again that it does.
        if browser.is_valid() == 1 {
            self.fail(browser.identifier());
        }
        host.fail(page, browser);
    }

    fn host(&self) -> Option<WebHost> {
        held(&self.host).as_ref().and_then(WeakHost::upgrade)
    }

    /// Browser `id` failed: its methods do not run their bodies until it has closed.
    pub(super) fn fail(&self, id: i32) {
        held(&self.failed).insert(id);
        self.any_failed.store(true, Ordering::Release);
    }

    pub fn any_failed(&self) -> bool {
        self.any_failed.load(Ordering::Acquire)
    }

    pub fn has_failed(&self, id: i32) -> bool {
        held(&self.failed).contains(&id)
    }

    /// Browser `id` has closed.
    pub fn forget(&self, id: i32) {
        let mut failed = held(&self.failed);
        failed.remove(&id);
        self.any_failed.store(!failed.is_empty(), Ordering::Release);
    }
}

/// A panic while one of these locks was held left nothing half-changed that matters.
fn held<T>(lock: &Mutex<T>) -> MutexGuard<'_, T> {
    lock.lock().unwrap_or_else(|e| e.into_inner())
}

contained! { wrap_task:
    struct Later {
        job: Arc<Mutex<Option<Job>>>,
    }

    impl Task {
        fn execute(&self) {
            let job = held(&self.job).take();
            if let Some(job) = job {
                job();
            }
        }
    }
}

/// A method may be called on any of CEF's threads, and a page closes on its UI thread.
fn on_ui_thread(job: Job) {
    let mut task = Later::new(Arc::new(Mutex::new(Some(job))));
    if post_task(ThreadId::UI, Some(&mut task)) == 0 {
        Channel::Shell
            .error("CEF takes no task, so the page that failed stays open")
            .say();
    }
}

#[cfg(test)]
thread_local! {
    static TESTS: std::cell::Cell<Option<&'static Guard>> = const { std::cell::Cell::new(None) };
}

/// This test's own guard from now on, on its thread.
#[cfg(test)]
pub(crate) fn tests_guard(end: fn(&str) -> !, post: fn(Job)) -> &'static Guard {
    let guard: &'static Guard = Box::leak(Box::new(Guard::new(end, post)));
    TESTS.set(Some(guard));
    guard
}

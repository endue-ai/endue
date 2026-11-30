//! What a panic in a method costs, through the binding's own C functions (`fakes.rs`): one that
//! reaches them ends the test's process. `refusals.rs` has what a method answers then, and
//! `sources.rs` that no method is left out.

mod refusals;
mod sources;

use std::cell::RefCell;
use std::os::raw::c_int;
use std::panic::{AssertUnwindSafe, catch_unwind};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use cef::*;

use super::fakes::{self, FakeBrowser};
use super::{Job, Owner, Stopped, stopped, tests_guard};
use crate::web_host::view::a11y::Exports;

thread_local! {
    static JOBS: RefCell<Vec<Job>> = const { RefCell::new(Vec::new()) };
}

fn later(job: Job) {
    JOBS.with_borrow_mut(|jobs| jobs.push(job));
}

/// How many jobs were left for later since the last time.
fn jobs() -> usize {
    JOBS.take().len()
}

/// Stands in for the end of the process, where no C function is between it and the test.
fn ends(why: &str) -> ! {
    panic!("{why}")
}

/// Why the process ended in `work`, if it did.
fn ended<T>(work: impl FnOnce() -> T) -> Option<String> {
    let payload = catch_unwind(AssertUnwindSafe(work)).err()?;
    Some(payload.downcast_ref::<String>().unwrap().clone())
}

type Ran = Arc<Mutex<Vec<&'static str>>>;

fn ran(ran: &Ran, what: &'static str) {
    ran.lock().unwrap().push(what);
}

contained! { wrap_request_handler:
    struct Page {
        ran: Ran,
    }

    impl RequestHandler {
        fn on_before_browse(
            &self,
            _browser: Option<&mut Browser>,
            _frame: Option<&mut Frame>,
            _request: Option<&mut Request>,
            _user_gesture: c_int,
            _is_redirect: c_int,
        ) -> c_int {
            ran(&self.ran, "browse");
            0
        }

        fn on_render_view_ready(&self, _browser: Option<&mut Browser>) {
            ran(&self.ran, "ready");
        }

        fn resource_request_handler(
            &self,
            _browser: Option<&mut Browser>,
            _frame: Option<&mut Frame>,
            _request: Option<&mut Request>,
            _is_navigation: c_int,
            _is_download: c_int,
            _request_initiator: Option<&CefString>,
            _disable_default_handling: Option<&mut c_int>,
        ) -> Option<ResourceRequestHandler> {
            ran(&self.ran, "handler");
            None
        }
    }
}

contained! { wrap_life_span_handler:
    struct Life {
        ran: Ran,
    }

    impl LifeSpanHandler {
        fn on_after_created(&self, _browser: Option<&mut Browser>) {
            ran(&self.ran, "created");
        }

        fn do_close(&self, _browser: Option<&mut Browser>) -> c_int {
            ran(&self.ran, "close");
            1
        }

        fn on_before_close(&self, _browser: Option<&mut Browser>) {
            ran(&self.ran, "closed");
        }
    }
}

#[test]
fn a_failed_surface_runs_no_body_but_still_refuses_and_cleans_up() {
    let guard = tests_guard(ends, later);
    let all = Ran::default();
    let taken = || std::mem::take(&mut *all.lock().unwrap());
    let (page, life) = (Page::new(all.clone()), Life::new(all.clone()));
    let (failed, other) = (
        &mut FakeBrowser::new(7).browser,
        &mut FakeBrowser::new(8).browser,
    );
    guard.fail(7);

    assert_eq!(page.on_before_browse(Some(failed), None, None, 0, 0), 1);
    page.on_render_view_ready(Some(failed));
    assert_eq!(taken(), [""; 0]);
    assert_eq!(page.on_before_browse(Some(other), None, None, 0, 0), 0);
    page.on_render_view_ready(Some(other));
    assert_eq!(taken(), ["browse", "ready"], "another page goes on");

    let handler = page.resource_request_handler(Some(failed), None, None, 0, 0, None, None);
    assert!(handler.is_none());
    assert_eq!(taken(), ["handler"], "what it hands over is contained");
    life.on_after_created(Some(failed));
    assert_eq!(life.do_close(Some(failed)), 1);
    assert!(guard.has_failed(7));
    life.on_before_close(Some(other));
    assert!(guard.has_failed(7));
    life.on_before_close(Some(failed));
    assert_eq!(taken(), ["created", "close", "closed", "closed"]);
    assert!(
        !guard.has_failed(7) && !guard.any_failed(),
        "it has closed, so no call asks who it is for any more"
    );
}

/// Stands in for the binding's macros where the end of the process must reach the test.
macro_rules! plain {
    ($vis:vis struct $name:ident { $($fields:tt)* } impl $base:ident { $($methods:tt)* }) => {
        $vis struct $name { $($fields)* }
        impl $name { $($methods)* }
    };
}

contained! { plain:
    struct Panics;

    impl Any {
        fn on_before_command_line_processing(&self, _switches: u8) {
            panic!("a test")
        }

        fn on_register_custom_schemes(&self) {
            panic!("a test")
        }

        fn on_context_initialized(&self) {
            panic!("a test")
        }

        fn load_handler(&self) -> Option<u8> {
            panic!("a test")
        }

        fn on_load_end(&self) {
            panic!("a test")
        }
    }
}

#[test]
fn the_guard_gives_up_where_it_says() {
    let guard = tests_guard(ends, later);
    let panics = Panics {};
    for (method, why) in [
        ("load_handler", ended(|| panics.load_handler())),
        (
            "on_before_command_line_processing",
            ended(|| panics.on_before_command_line_processing(0)),
        ),
        (
            "on_register_custom_schemes",
            ended(|| panics.on_register_custom_schemes()),
        ),
        (
            "on_context_initialized",
            ended(|| panics.on_context_initialized()),
        ),
    ] {
        let why = why.expect(method);
        let says = format!("::Panics::{method} has no answer to give instead");
        assert!(why.ends_with(&says), "{why}");
    }
    jobs();

    // The third panic of one method within ten seconds, whoever's they were.
    assert_eq!(ended(|| panics.on_load_end()), None);
    stopped("another", Stopped::Panicked, Owner::default);
    assert_eq!(ended(|| panics.on_load_end()), None);
    assert_eq!(jobs(), 3);
    let why = ended(|| panics.on_load_end()).expect("the third");
    assert!(
        why.ends_with("::Panics::on_load_end panicked 3 times within 10s"),
        "{why}"
    );
    let start = Instant::now();
    let after = |ms| start + Duration::from_millis(ms);
    let last: Vec<bool> = [0, 5_000, 10_000, 14_999, 25_000]
        .map(|ms| guard.last("timed", after(ms)))
        .into();
    assert_eq!(last, [false, false, false, true, false]);

    // Dealing with a panic panics.
    tests_guard(ends, |_| panic!("a test"));
    let why = ended(|| panics.on_load_end());
    assert_eq!(why.as_deref(), Some("dealing with a panic panicked too"));
}

contained! { plain [browser]:
    struct OfBrowser {
        browser: Browser,
    }

    impl Any {
        fn execute(&self) {}
    }
}

contained! { plain [frame]:
    struct OfFrame {
        frame: Frame,
    }

    impl Any {
        fn execute(&self) {}
    }
}

contained! { plain [exports]:
    struct OfExports {
        exports: Exports,
    }

    impl Any {
        fn execute(&self) {}
    }
}

#[test]
fn a_call_without_a_browser_is_for_the_one_its_block_names() {
    let guard = tests_guard(ends, later);
    for (id, panicked) in [(8, 0), (7, 1)] {
        let page = FakeBrowser::new(id);
        guard.faults.set("OfBrowser::execute", Some(7));
        let browser = page.browser.clone();
        OfBrowser { browser }.execute();
        assert_eq!(jobs(), panicked);

        guard.faults.set("OfFrame::execute", Some(7));
        let frame = fakes::frame(&page);
        OfFrame { frame }.execute();
        assert_eq!(jobs(), panicked);

        guard.faults.set("OfExports::execute", Some(7));
        let exports = Exports::default();
        exports.lock().browser = Some(page.browser.clone());
        OfExports { exports }.execute();
        assert_eq!(jobs(), panicked);
    }
}

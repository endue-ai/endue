//! A page whose callback panicked, in a host without CEF (`contained/fakes.rs`).

use std::cell::RefCell;
use std::collections::BTreeMap;
use std::path::Path;
use std::sync::Mutex;

use desk_compositor::{AttachError, Attached, Source, headless};
use desk_surface::generated::{CompositorMessage, SurfaceAttach};

use super::*;
use crate::contained::{Job, fakes::FakeBrowser, tests_guard};
use crate::web_host::relay::Relay;
use crate::web_host::render::{SurfaceRender, popup::Place, popup_room::Room};
use crate::web_host::view::{SharedView, View};
use crate::web_host::{DEFAULT_PACE, OutAsk, Record};

const NOTES: &str = "main.endue-notes";
const FILES: &str = "main.endue-files";

thread_local! {
    static JOBS: RefCell<Vec<Job>> = const { RefCell::new(Vec::new()) };
}

fn later(job: Job) {
    JOBS.with_borrow_mut(|jobs| jobs.push(job));
}

/// Run what was left for later; how much it was.
fn run_jobs() -> usize {
    let jobs = JOBS.take();
    let all = jobs.len();
    jobs.into_iter().for_each(|job| job());
    all
}

fn ends(why: &str) -> ! {
    panic!("{why}")
}

/// What a host's surfaces said.
#[derive(Default)]
struct Sink {
    gpu: Option<headless::Headless>,
    attached: Mutex<Vec<String>>,
    died: Mutex<Vec<(String, SurfaceDeathReason, Option<i64>)>>,
    /// It panics when a surface dies.
    breaks: bool,
}

impl Sink {
    fn attached(&self) -> Vec<String> {
        std::mem::take(&mut *self.attached.lock().unwrap())
    }

    fn died(&self) -> Vec<(String, SurfaceDeathReason, Option<i64>)> {
        std::mem::take(&mut *self.died.lock().unwrap())
    }
}

impl SurfaceSink for Sink {
    fn attach(&self, attach: &SurfaceAttach, _: Source<'_>) -> Result<Attached, AttachError> {
        self.attached.lock().unwrap().push(attach.surface.clone());
        Ok(Attached {
            released: Vec::new(),
            copied_px: 0,
            size: (1, 1),
        })
    }

    fn message(&self, message: SurfaceMessage) {
        assert!(!self.breaks, "a test");
        if let SurfaceMessage::SurfaceDied(died) = message {
            let died = (died.surface, died.reason, died.exit_code);
            self.died.lock().unwrap().push(died);
        }
    }

    fn popup(&self, _: &str, _: Option<Place>) {}

    fn tooltip(&self, _: &str, _: &str) {}

    fn device(&self) -> (wgpu::Device, wgpu::Queue) {
        let gpu = self.gpu.as_ref().expect("a test that paints");
        (gpu.device.clone(), gpu.queue.clone())
    }
}

/// A host that says what happens to `sink`, as this test's guard knows it.
fn host(sink: &Arc<Sink>) -> WebHost {
    let host = WebHost {
        inner: Arc::default(),
        sink: Arc::clone(sink) as Arc<dyn SurfaceSink>,
        relay: Relay::default(),
        desk: None,
        shared_textures: false,
    };
    crate::contained::hosted(&host);
    host
}

/// `host` shows `surface` in `browser`, in `state`.
fn show(host: &WebHost, surface: &str, state: State, browser: Option<&FakeBrowser>) -> SharedView {
    let view = SharedView::new(View::new(surface, (4, 4), 1.0, false));
    let record = Record {
        app: String::new(),
        state,
        view: view.clone(),
        browser: browser.map(|fake| fake.browser.clone()),
        pacing: frames::Pacing::new(DEFAULT_PACE),
        drag: drag::DragIds::default(),
        composing: None,
    };
    host.inner().records.insert(surface.to_owned(), record);
    view
}

const LIVE: State = State::Live { hidden: false };

/// A host that says nothing to anyone.
pub(in crate::web_host) fn quiet_host() -> WebHost {
    host(&Arc::new(Sink::default()))
}

/// `host` shows `surface` in `browser`.
pub(in crate::web_host) fn show_live(host: &WebHost, surface: &str, fake: Option<&FakeBrowser>) {
    show(host, surface, LIVE, fake);
}

fn state(host: &WebHost, surface: &str) -> Option<State> {
    host.inner().records.get(surface).map(|r| r.state)
}

/// In a process of its own, as the crash reports' hook is for a whole process.
#[test]
fn a_panic_costs_its_surface_and_nothing_else() {
    const CHILD: &str = "DESK_TEST_CALLBACK_PANIC";
    if let Some(data) = std::env::var_os(CHILD) {
        return one_of_two_panics(Path::new(&data));
    }
    if headless::headless_device().is_err() {
        return; // no GPU to upload a paint to
    }
    let data = std::env::temp_dir().join(format!("desk-callback-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&data);
    let test = "web_host::failed::tests::a_panic_costs_its_surface_and_nothing_else";
    let child = std::process::Command::new(std::env::current_exe().unwrap())
        .args([test, "--exact", "--nocapture"])
        .env(CHILD, &data)
        .output()
        .unwrap();
    let said = String::from_utf8_lossy(&child.stdout) + String::from_utf8_lossy(&child.stderr);
    let _ = std::fs::remove_dir_all(&data);
    assert!(child.status.success(), "{said}");
    assert!(said.contains("1 passed"), "{said}");
}

fn one_of_two_panics(data: &Path) {
    let reports = desk_boot::crash::install("0.0.0", data, None).crashes;
    let guard = tests_guard(ends, later);
    let sink = Arc::new(Sink {
        gpu: headless::headless_device().ok(),
        ..Default::default()
    });
    let host = host(&sink);
    let (notes, files) = (FakeBrowser::new(7), FakeBrowser::new(8));
    let page = |surface, browser| {
        let view = show(&host, surface, LIVE, Some(browser));
        let sink = Arc::clone(&sink) as Arc<dyn SurfaceSink>;
        (view.clone(), SurfaceRender::new(view, sink, Room::none()))
    };
    let (notes_view, notes_paints) = page(NOTES, &notes);
    let (_, files_paints) = page(FILES, &files);
    let pixels = [0_u8; 4 * 4 * 4];
    let paint = |render: &RenderHandler, fake: &FakeBrowser| {
        let mut browser = fake.browser.clone();
        let whole = PaintElementType::VIEW;
        render.on_paint(Some(&mut browser), whole, None, pixels.as_ptr(), 4, 4);
        sink.attached()
    };
    assert_eq!(paint(&notes_paints, &notes), [NOTES]);
    assert_eq!(paint(&files_paints, &files), [FILES]);

    host.panic_next(NOTES, "SurfaceRender::on_paint").unwrap();
    assert_eq!(paint(&files_paints, &files), [FILES], "not its panic");
    assert_eq!(reports.count(), 0);
    assert_eq!(paint(&notes_paints, &notes), [""; 0]);
    assert_eq!(reports.count(), 1);
    let (_, report) = reports.newest().unwrap();
    assert_eq!(report["kind"], "panic");
    assert_eq!(report["message"], "a check asked this callback to panic");

    // Its methods stop at once, and the rest is for CEF's UI thread.
    assert!(guard.has_failed(7) && !guard.has_failed(8));
    assert_eq!(paint(&notes_paints, &notes), [""; 0]);
    assert_eq!(paint(&files_paints, &files), [FILES]);
    assert_eq!(
        (state(&host, NOTES), notes.asked.taken().len()),
        (Some(LIVE), 0)
    );
    assert_eq!(run_jobs(), 1);
    assert_eq!(state(&host, NOTES), Some(State::Asleep { hidden: false }));
    assert_eq!(notes.asked.taken(), ["close 1"]);
    let crashed = (NOTES.to_owned(), SurfaceDeathReason::Crashed, None);
    assert_eq!(sink.died(), [crashed]);

    // The other one is as it was, and so is the process.
    assert_eq!(state(&host, FILES), Some(LIVE));
    assert_eq!(files.asked.taken(), [""; 0]);
    assert_eq!(paint(&files_paints, &files), [FILES]);
    assert_eq!(reports.count(), 1);

    // Its next browser's frames go on from its last one's, which the compositor has.
    let next = notes_view.lock().next_frame((4, 4));
    assert_eq!(next, (2, 1));
}

/// Have `browser` fail as a callback of its that panicked makes it.
fn fail(host: &WebHost, fake: &FakeBrowser) {
    let page = host.page_of(fake.browser.identifier(), None).unwrap();
    host.fail(page, &fake.browser);
}

#[test]
fn a_surface_fails_only_in_the_browser_it_has() {
    let sink = Arc::new(Sink::default());
    let host = host(&sink);
    let [old, new] = [7, 8].map(FakeBrowser::new);
    show(&host, NOTES, LIVE, Some(&new));
    assert_eq!(host.page_of(7, None), None);
    assert!(!host.shows(7) && host.shows(8));
    // What has its lock does not wait for a callback that panics in it.
    let held = host.inner();
    assert!(!host.shows(8));
    drop(held);

    // One that sleeps or is gone has told of its end, and its browser closes already.
    for done in [State::Asleep { hidden: true }, State::Gone] {
        show(&host, NOTES, done, Some(&old));
        fail(&host, &old);
        assert_eq!(state(&host, NOTES), Some(done));
    }
    // One whose renderer died too is asleep from now on: its wake opens another browser.
    show(&host, NOTES, State::Dead { hidden: true }, Some(&old));
    fail(&host, &old);
    assert_eq!(state(&host, NOTES), Some(State::Asleep { hidden: true }));
    assert_eq!(old.asked.taken(), ["close 1"]);
    assert!(sink.died().is_empty(), "each was told before");

    // The method that cleans up after it panicked, so this does.
    show(&host, NOTES, State::Gone, Some(&new));
    new.close();
    fail(&host, &new);
    assert_eq!(state(&host, NOTES), None);
    assert_eq!(new.asked.taken(), [""; 0]);
}

#[test]
fn every_other_page_that_fails_closes_in_its_own_way() {
    let host = host(&Arc::new(Sink::default()));

    // A window's page is forgotten, so that its window opens another.
    for closed in [false, true] {
        let fake = FakeBrowser::new(7);
        show(&host, "window:notes", LIVE, Some(&fake));
        if closed {
            fake.close();
        }
        assert_eq!(
            host.page_of(7, None),
            Some(Page::Window("window:notes".into()))
        );
        fail(&host, &fake);
        assert_eq!(state(&host, "window:notes"), None);
        assert_eq!(fake.asked.taken().len(), usize::from(!closed));
    }

    // An app in an OS window opens there again: the host waits for another browser.
    let ask = OutAsk {
        window: "notes".into(),
        app: "endue.notes".into(),
        title: "Notes".into(),
    };
    host.load(NOTES, "desk-app-surface://main.endue-notes/");
    host.set_out(BTreeMap::from([(NOTES.to_owned(), ask)]));
    let create = serde_json::json!({
        "type": "create", "surface": NOTES, "app": "endue.notes", "view": "main",
        "size": { "width": 4, "height": 4 }, "scale": 1, "format": "bgra8",
    });
    host.send(&serde_json::from_value::<CompositorMessage>(create).unwrap());
    let out = FakeBrowser::new(8);
    assert!(host.app_opened(NOTES, Some(out.browser.clone())));
    assert_eq!(host.page_of(8, None), Some(Page::Out(NOTES.into())));
    fail(&host, &out);
    assert_eq!(host.page_of(8, None), None);
    assert_eq!(host.app_surfaces(), [NOTES]);

    // One that the host does not have yet closes, and so does one it does not have any more.
    let made = FakeBrowser::new(9);
    assert_eq!(host.page_of(9, None), None, "the desk's own page goes on");
    let page = host.page_of(9, Some(FILES.into())).unwrap();
    assert_eq!(page, Page::Made(FILES.into()));
    host.fail(page, &made.browser);
    assert_eq!(made.asked.taken(), ["close 1"]);
}

#[test]
fn a_panic_while_a_page_is_closed_ends_the_process() {
    tests_guard(ends, later);
    let sink = Arc::new(Sink {
        breaks: true,
        ..Default::default()
    });
    let host = host(&sink);
    let fake = FakeBrowser::new(7);
    show(&host, NOTES, LIVE, Some(&fake));
    host.panic_next(NOTES, "Loads::on_load_end").unwrap();
    let loads = Loads::new();
    loads.on_load_end(Some(&mut fake.browser.clone()), None, 200);
    let why = std::panic::catch_unwind(run_jobs).unwrap_err();
    let why = why.downcast_ref::<String>().map(String::as_str);
    assert_eq!(why, Some("dealing with a panic panicked too"));
}

contained! { wrap_load_handler:
    struct Loads;

    impl LoadHandler {
        fn on_load_end(
            &self,
            _browser: Option<&mut Browser>,
            _frame: Option<&mut Frame>,
            _http_status_code: ::std::os::raw::c_int,
        ) {
        }
    }
}

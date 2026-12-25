//! Trial pages (ADR 0958): the page of an app that is not installed, opened where the person never
//! sees it, for app.trial. The core asks through [`PageTrialOpener`]; the page opens in a windowless
//! browser of its own that the compositor never draws, painted in software at the size the app
//! declares and a scale of one. Its files are served from memory on a host of their own
//! (`desk-trial-<n>.<app label>`, `files_for`), through the same app scheme as an app's surface: the
//! app frames' CSP keeps the network away and its document at the top keeps the frames' sandbox. The
//! browser is marked as a web view's, so its renderer gives it no bridge (`renderer::WEB_VIEW`); it
//! goes nowhere but its own host (`client.rs`), and what it asks of the person is refused. The
//! page's own scripts play the desk and say how it went in one console line, `desk.trial <json>`,
//! which comes back as it is; after `WAIT` with none, or once it did not load, it ends anyway. The
//! picture is its last paint, painted again once it reported. One trial at a time.

mod client;

use std::collections::BTreeMap;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::mpsc::{self, Receiver, RecvTimeoutError};
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::{Duration, Instant};

use cef::*;
use desk_core::{FileUrl, PageTrial, PageTrials, PageTried};

use crate::pump::Pump;

/// The longest a trial waits for its page's report.
pub const WAIT: Duration = Duration::from_secs(10);
/// How long it waits for the paint it asks for once the page reported.
const REPAINT: Duration = Duration::from_millis(500);
/// What a report line starts with.
pub const REPORT: &str = "desk.trial ";
/// The first label of a trial's host; a number follows.
const SURFACE: &str = "desk-trial-";

/// The trials' files, by host, while each runs.
static FILES: Mutex<BTreeMap<String, Arc<TrialFiles>>> = Mutex::new(BTreeMap::new());
/// One trial at a time.
static ONE: Mutex<()> = Mutex::new(());
static NEXT: AtomicU64 = AtomicU64::new(1);

fn files() -> MutexGuard<'static, BTreeMap<String, Arc<TrialFiles>>> {
    FILES.lock().unwrap_or_else(|e| e.into_inner())
}

/// One trial's files: what the app scheme serves on its host.
pub struct TrialFiles {
    app: String,
    by_path: BTreeMap<String, Vec<u8>>,
}

impl desk_web::app_scheme::Source for TrialFiles {
    fn app_file(&self, id: &str, path: &str) -> std::io::Result<Vec<u8>> {
        let found = (id == self.app).then(|| self.by_path.get(path)).flatten();
        found
            .cloned()
            .ok_or_else(|| std::io::Error::from(std::io::ErrorKind::NotFound))
    }

    fn file_url(&self, _token: &str) -> Option<FileUrl> {
        None
    }

    fn library(&self, _id: &str) -> bool {
        false
    }
}

/// The files a request for `url` is served from, when it is on a running trial's host.
pub fn files_for(url: &str) -> Option<Arc<TrialFiles>> {
    let rest = url.strip_prefix("desk-app-surface://")?;
    let host = rest.split(['/', '?', '#', ':']).next()?;
    files().get(host).cloned()
}

/// An app id as one host label, as `app-origins.ts` makes it: every `-` doubled, then every `.` a `-`.
pub fn label_of(app: &str) -> String {
    app.replace('-', "--").replace('.', "-")
}

/// BGRA rows, as CEF paints them, as RGBA rows.
fn rgba_of(bgra: &[u8]) -> Vec<u8> {
    let mut rgba = bgra.to_vec();
    for pixel in rgba.as_chunks_mut::<4>().0 {
        pixel.swap(0, 2);
    }
    rgba
}

/// RGBA rows as a PNG.
pub fn png_of(width: u32, height: u32, rgba: &[u8]) -> Result<Vec<u8>, String> {
    let mut png = Vec::new();
    let mut encoder = png::Encoder::new(&mut png, width, height);
    encoder.set_color(png::ColorType::Rgba);
    encoder.set_depth(png::BitDepth::Eight);
    let mut writer = encoder.write_header().map_err(|e| e.to_string())?;
    writer.write_image_data(rgba).map_err(|e| e.to_string())?;
    writer.finish().map_err(|e| e.to_string())?;
    Ok(png)
}

/// What a trial's browser tells the waiting call.
#[derive(Debug, PartialEq)]
pub enum Heard {
    /// The page's report, after `desk.trial `.
    Report(String),
    /// The page did not load, or its renderer stopped.
    Unloaded(String),
    /// It painted.
    Painted,
    /// Its browser did not open.
    Failed(String),
}

/// What a trial's browser keeps: its last paint and the browser itself, until it closes.
#[derive(Default)]
pub struct Kept {
    paint: Option<(u32, u32, Vec<u8>)>,
    browser: Option<Browser>,
}

pub type Shared = Arc<Mutex<Kept>>;

fn kept(shared: &Shared) -> MutexGuard<'_, Kept> {
    shared.lock().unwrap_or_else(|e| e.into_inner())
}

/// The core's way to open trial pages: through the event loop, waiting on the bridge's thread.
pub struct PageTrialOpener {
    pump: Pump,
}

impl PageTrialOpener {
    pub fn new(pump: Pump) -> Self {
        Self { pump }
    }

    /// Run `job` with the trial's browser host on the event loop.
    fn on_host(&self, shared: &Shared, job: impl FnOnce(BrowserHost) + Send + 'static) {
        let shared = Arc::clone(shared);
        self.pump.run(move |_, _| {
            let host = kept(&shared).browser.as_ref().and_then(Browser::host);
            if let Some(host) = host {
                job(host);
            }
        });
    }
}

/// Removes a trial's files and closes its browser, however the trial ends.
struct Ending<'a> {
    opener: &'a PageTrialOpener,
    host: String,
    shared: Shared,
}

impl Drop for Ending<'_> {
    fn drop(&mut self) {
        files().remove(&self.host);
        self.opener
            .on_host(&self.shared, |host| host.close_browser(1));
    }
}

/// Wait for what ends a trial, at most until `deadline`: its report, or why it did not load.
fn heard_end(heard: &Receiver<Heard>, deadline: Instant) -> Result<Option<Heard>, String> {
    loop {
        let left = deadline.saturating_duration_since(Instant::now());
        match heard.recv_timeout(left) {
            Ok(Heard::Painted) => {}
            Ok(Heard::Failed(why)) => return Err(why),
            Ok(end) => return Ok(Some(end)),
            Err(RecvTimeoutError::Timeout | RecvTimeoutError::Disconnected) => return Ok(None),
        }
    }
}

impl PageTrials for PageTrialOpener {
    fn trial(&self, trial: PageTrial) -> Result<PageTried, String> {
        let _one = ONE.lock().unwrap_or_else(|e| e.into_inner());
        let n = NEXT.fetch_add(1, Ordering::Relaxed);
        let host = format!("{SURFACE}{n}.{}", label_of(&trial.app));
        let url = format!("desk-app-surface://{host}/{}/{}", trial.app, trial.entry);
        let by_path = trial.files.into_iter().collect();
        let own = TrialFiles {
            app: trial.app,
            by_path,
        };
        files().insert(host.clone(), Arc::new(own));
        let shared = Shared::default();
        let ending = Ending {
            opener: self,
            host: host.clone(),
            shared: Arc::clone(&shared),
        };
        let (tell, heard) = mpsc::channel();
        let size = (trial.width.max(1), trial.height.max(1));
        let opened = client::Opened {
            host,
            size,
            shared: Arc::clone(&shared),
            tell,
        };
        self.pump.run(move |_, _| client::open(opened, &url));
        let end = heard_end(&heard, Instant::now() + WAIT)?;
        let mut tried = PageTried::default();
        match end {
            Some(Heard::Report(report)) => tried.report = Some(report),
            Some(Heard::Unloaded(why)) => tried.unloaded = Some(why),
            _ => {}
        }
        // Once it reported, the picture is of the page as it is now.
        if tried.report.is_some() {
            self.on_host(&shared, |host| host.invalidate(PaintElementType::VIEW));
            let until = Instant::now() + REPAINT;
            while let Ok(next) = heard.recv_timeout(until.saturating_duration_since(Instant::now()))
            {
                if next == Heard::Painted {
                    break;
                }
            }
        }
        let paint = kept(&shared).paint.take();
        drop(ending);
        if let Some((width, height, bgra)) = paint {
            tried.png = Some(png_of(width, height, &rgba_of(&bgra))?);
            (tried.width, tried.height) = (width, height);
        }
        Ok(tried)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use desk_web::app_scheme::{self, Bundled};

    static BUNDLED: Bundled = Bundled {
        sdk: "sdk",
        ui: "ui",
        tokens: "tokens",
        base: "base",
        extra: |_| None,
    };

    fn ask(url: &str, source: &TrialFiles) -> http::Response<Vec<u8>> {
        let request = http::Request::get(url).body(Vec::new()).unwrap();
        app_scheme::respond(&request, source, &BUNDLED)
    }

    fn counter() -> TrialFiles {
        let by_path = [
            ("index.html".to_owned(), b"<p>0</p>".to_vec()),
            ("ui/app.js".to_owned(), b"1".to_vec()),
        ];
        TrialFiles {
            app: "local.counter".to_owned(),
            by_path: by_path.into_iter().collect(),
        }
    }

    #[test]
    fn an_app_id_is_one_label_as_the_runtime_makes_it() {
        assert_eq!(label_of("local.counter"), "local-counter");
        assert_eq!(label_of("local.my-app"), "local-my--app");
        let host = format!("desk-trial-3.{}", label_of("local.my-app"));
        let parsed = app_scheme::hosts::Host::parse(Some(&host));
        assert!(
            matches!(parsed, Some(app_scheme::hosts::Host::Surface { ref app, .. }) if app == "local.my-app"),
            "{parsed:?}"
        );
    }

    #[test]
    fn a_trials_files_are_served_on_its_host_alone_with_the_app_frames_csp() {
        let on = "desk-app-surface://desk-trial-1.local-counter";
        let page = ask(&format!("{on}/local.counter/index.html"), &counter());
        assert_eq!(page.status(), 200);
        assert_eq!(page.body(), b"<p>0</p>");
        let csp = page.headers().get("content-security-policy").unwrap();
        assert!(csp.to_str().unwrap().contains("default-src"), "{csp:?}");
        assert_eq!(
            ask(&format!("{on}/local.counter/ui/app.js"), &counter()).body(),
            b"1"
        );
        assert_eq!(
            ask(&format!("{on}/local.counter/missing.js"), &counter()).status(),
            404
        );
        // Another app's files, and files the desk keeps for URLs, are not the trial's to serve.
        assert_eq!(
            ask(&format!("{on}/endue.notes/index.html"), &counter()).status(),
            403
        );
        assert_eq!(
            ask(&format!("{on}/_desk/file/token/a.txt"), &counter()).status(),
            404
        );
        // The desk's own files load there, as on any app's host.
        assert_eq!(
            ask(&format!("{on}/_desk/tokens.css"), &counter()).body(),
            b"tokens"
        );
    }

    #[test]
    fn only_a_running_trials_host_has_files() {
        let host = "desk-trial-999.local-counter".to_owned();
        files().insert(host.clone(), Arc::new(counter()));
        assert!(
            files_for(&format!(
                "desk-app-surface://{host}/local.counter/index.html"
            ))
            .is_some()
        );
        assert!(
            files_for("desk-app-surface://main.local-counter/local.counter/index.html").is_none()
        );
        assert!(files_for("https://desk-trial-999.local-counter/").is_none());
        files().remove(&host);
        assert!(
            files_for(&format!(
                "desk-app-surface://{host}/local.counter/index.html"
            ))
            .is_none()
        );
    }

    #[test]
    fn a_paint_becomes_a_png_of_its_size_in_rgba() {
        let bgra = [10, 20, 30, 255, 1, 2, 3, 128];
        assert_eq!(rgba_of(&bgra), [30, 20, 10, 255, 3, 2, 1, 128]);
        let png = png_of(2, 1, &rgba_of(&bgra)).unwrap();
        let decoder = png::Decoder::new(std::io::Cursor::new(png));
        let mut reader = decoder.read_info().unwrap();
        let mut out = vec![0; reader.output_buffer_size().unwrap()];
        let info = reader.next_frame(&mut out).unwrap();
        assert_eq!((info.width, info.height), (2, 1));
        assert_eq!(&out[..8], [30, 20, 10, 255, 3, 2, 1, 128]);
    }

    #[test]
    fn a_trial_ends_at_its_report_or_its_failure_and_waits_through_paints() {
        let (tell, heard) = mpsc::channel();
        tell.send(Heard::Painted).unwrap();
        tell.send(Heard::Report("{}".to_owned())).unwrap();
        let soon = Instant::now() + Duration::from_millis(50);
        assert_eq!(
            heard_end(&heard, soon),
            Ok(Some(Heard::Report("{}".to_owned())))
        );
        tell.send(Heard::Failed("no browser".to_owned())).unwrap();
        assert_eq!(heard_end(&heard, soon), Err("no browser".to_owned()));
        // Nothing in time is no report, as is a browser that went without a word.
        assert_eq!(
            heard_end(&heard, Instant::now() + Duration::from_millis(20)),
            Ok(None)
        );
        drop(tell);
        assert_eq!(
            heard_end(&heard, Instant::now() + Duration::from_secs(5)),
            Ok(None)
        );
    }
}

//! app.trial (ADR 0958): a page of an app that is not installed, opened where the person never sees
//! it and where it reaches nothing, then pictured. The shell does the opening (`PageTrials`): the
//! files are served from memory on a host of their own, under the app frames' CSP and sandbox and
//! with no bridge, and the page's own scripts play the desk. The page says how it went in one
//! console line, its own words, which the caller reads; the core only keeps the picture, as the
//! app's trial picture beside the builds folder (`core_app_build`). A quality check, not a safety
//! boundary: what keeps the person safe is that the page reaches nothing. A trial that stands for an
//! app's saved files (`source`, app.source's digest) is kept with its picture for app.export.

use std::collections::HashMap;
use std::sync::{Arc, Mutex};

use base64::Engine as _;
use desk_bridge::{AppTrialParams, AppTrialResult, ErrorCode, Permission};

use crate::handler::{Answer, Core, error, io_error, json};
use crate::perm::Target;

/// The most bytes the files of one trial hold together: what one save holds.
pub const TRIAL_MAX: usize = crate::core_app_save::TEXT_MAX;
/// The page's least and greatest size in CSS pixels, as the spec says.
const WIDTHS: std::ops::RangeInclusive<u64> = 160..=2000;
const HEIGHTS: std::ops::RangeInclusive<u64> = 120..=2000;
/// The most bytes of the page's report that are read.
const REPORT_MAX: usize = 64 << 10;
/// The page opened when none is named.
const ENTRY: &str = "index.html";

/// One page to open: the app's files by path, the page among them, and its size in CSS pixels.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct PageTrial {
    pub app: String,
    pub files: Vec<(String, Vec<u8>)>,
    pub entry: String,
    pub width: u32,
    pub height: u32,
}

/// How a trial went, as the shell saw it.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct PageTried {
    /// What the page reported after `desk.trial `: its own words, unread here.
    pub report: Option<String>,
    /// Why the page did not load, when it did not.
    pub unloaded: Option<String>,
    /// The picture of the page as a PNG, when it painted.
    pub png: Option<Vec<u8>>,
    /// The picture's size in pixels.
    pub width: u32,
    pub height: u32,
}

/// What opens trial pages: the shell. Called on the bridge's own threads, never on the shell's
/// event loop; it answers within the trial's own wait.
pub trait PageTrials: Send + Sync {
    fn trial(&self, trial: PageTrial) -> Result<PageTried, String>;
}

/// The trials' opener, once a shell gave one, and the last trial of each saved app by its id.
#[derive(Default)]
pub(crate) struct Trials(
    Mutex<Option<Arc<dyn PageTrials>>>,
    Mutex<HashMap<String, Tried>>,
);

/// A trial that stood for an app's saved files (ADR 0961): their digest, its picture with its size,
/// and the page's report, which a submission carries for the market's reviewer (ADR 0967).
#[derive(Clone)]
pub(crate) struct Tried {
    pub(crate) source: String,
    pub(crate) png: Option<Vec<u8>>,
    pub(crate) width: u32,
    pub(crate) height: u32,
    pub(crate) report: Option<serde_json::Map<String, serde_json::Value>>,
}

impl Trials {
    fn opener(&self) -> Option<Arc<dyn PageTrials>> {
        self.0.lock().unwrap_or_else(|e| e.into_inner()).clone()
    }

    /// The last trial that stood for `app`'s saved files, while the desk runs.
    pub(crate) fn of(&self, app: &str) -> Option<Tried> {
        let held = self.1.lock().unwrap_or_else(|e| e.into_inner());
        held.get(app).cloned()
    }

    fn keep(&self, app: &str, tried: Tried) {
        let mut held = self.1.lock().unwrap_or_else(|e| e.into_inner());
        held.insert(app.to_owned(), tried);
    }
}

/// The page's report as an object, when it is one and not too long.
fn report_of(text: &str) -> Option<serde_json::Map<String, serde_json::Value>> {
    if text.len() > REPORT_MAX {
        return None;
    }
    match serde_json::from_str(text) {
        Ok(serde_json::Value::Object(map)) => Some(map),
        _ => None,
    }
}

impl Core {
    /// Open trial pages through `opener` from now on (`None`: no shell, every call answers
    /// `unsupported`).
    pub fn set_page_trials(&self, opener: Option<Arc<dyn PageTrials>>) {
        *self.trials.0.lock().unwrap_or_else(|e| e.into_inner()) = opener;
    }

    pub(crate) fn app_trial(&self, caller: &str, params: AppTrialParams) -> Answer {
        self.check(caller, &Permission::AppManage(params.scope), &Target::None)?;
        let invalid = |why: String| Err(error(ErrorCode::InvalidParams, why));
        let app = params.app.to_string();
        if !app.starts_with("local.") {
            return invalid(format!("a trial opens an app inside local., not {app}"));
        }
        if !WIDTHS.contains(&params.width) || !HEIGHTS.contains(&params.height) {
            return invalid(format!(
                "a trial page is {WIDTHS:?} wide and {HEIGHTS:?} high, not {} by {}",
                params.width, params.height
            ));
        }
        let files = crate::core_app_save::text_files(params.files)?;
        if files.len() > 64 {
            return invalid("a trial opens at most 64 files".to_owned());
        }
        let entry = params.entry.unwrap_or_else(|| ENTRY.to_owned());
        if !files.contains_key(&entry) || !entry.ends_with(".html") {
            return invalid(format!("the files have no page {entry} to open"));
        }
        let opener = self.trials.opener().ok_or_else(|| {
            error(
                ErrorCode::Unsupported,
                "this desk has no shell to open a trial page".to_owned(),
            )
        })?;
        let files = files.into_iter().collect();
        let size = |v: u64| u32::try_from(v).unwrap_or(u32::MAX);
        let trial = PageTrial {
            app: app.clone(),
            files,
            entry,
            width: size(params.width),
            height: size(params.height),
        };
        let tried = opener
            .trial(trial)
            .map_err(|why| error(ErrorCode::Internal, why))?;
        let picture = match &tried.png {
            Some(png) => Some(self.keep_trial_picture(&app, png).map_err(io_error)?),
            None => None,
        };
        let report = tried.report.as_deref().and_then(report_of);
        if let Some(source) = params.source {
            let (png, report) = (tried.png.clone(), report.clone());
            let (width, height) = (tried.width.max(1), tried.height.max(1));
            let kept = Tried {
                source,
                png,
                width,
                height,
                report,
            };
            self.trials.keep(&app, kept);
        }
        json(AppTrialResult {
            app: params.app,
            report,
            unloaded: tried.unloaded,
            image: tried
                .png
                .as_ref()
                .map(|png| base64::engine::general_purpose::STANDARD.encode(png)),
            width: u64::from(tried.width.max(1)),
            height: u64::from(tried.height.max(1)),
            picture: picture.map(|path| path.display().to_string()),
        })
    }
}

#[cfg(test)]
mod tests {
    use super::report_of;

    #[test]
    fn only_an_object_of_a_reasonable_size_is_a_report() {
        assert!(report_of(r#"{"problems":[],"blank":false}"#).is_some());
        assert!(report_of("[1,2]").is_none());
        assert!(report_of("\"words\"").is_none());
        assert!(report_of("{not json").is_none());
        assert!(report_of("").is_none());
        let long = format!(r#"{{"a":"{}"}}"#, "x".repeat(70_000));
        assert!(report_of(&long).is_none());
    }
}

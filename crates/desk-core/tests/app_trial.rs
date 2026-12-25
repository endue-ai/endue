//! app.trial through `Core::handle` (ADR 0958): a page of an app that is not installed, opened by
//! the shell the core was handed where the person never sees it, then pictured. It needs
//! `app:manage` and opens only apps inside `local.`, the files as a save takes them (2 MiB, each
//! path once and inside the folder) with the page among them, at a size the spec allows. The page's report comes back as its own words (an object, or nothing), and the picture
//! is kept beside the builds folder, replaced by the next trial and gone with the app's build or
//! seven days after its last trial. A desk without a shell answers `unsupported`.

mod support;

use std::fs;
use std::path::PathBuf;
use std::sync::{Arc, Mutex};

use base64::Engine;
use desk_bridge::ErrorCode;
use desk_core::{Core, PageTrial, PageTrials, PageTried, TRIAL_MAX};
use serde_json::{Value, json};
use support::{app_manage, call, grant, home, roots};

const APP: &str = "local.counter";
/// The 2 by 1 PNG of the bridge's vectors.
const PNG: &str = "iVBORw0KGgoAAAANSUhEUgAAAAIAAAABCAYAAAD0In+KAAAAEUlEQVR4nGP4z8DwHwQZGBgAQd8E/G4fLSoAAAAASUVORK5CYII=";

/// A shell that answers what it is told to, and records each page it was asked to open.
struct Shell {
    asked: Mutex<Vec<PageTrial>>,
    answer: Mutex<Result<PageTried, String>>,
}

impl Shell {
    fn answering(answer: Result<PageTried, String>) -> Arc<Shell> {
        Arc::new(Shell {
            asked: Mutex::default(),
            answer: Mutex::new(answer),
        })
    }

    fn painted(report: &str) -> Arc<Shell> {
        Shell::answering(Ok(PageTried {
            report: Some(report.to_owned()),
            png: Some(png()),
            width: 2,
            height: 1,
            ..PageTried::default()
        }))
    }
}

impl PageTrials for Shell {
    fn trial(&self, trial: PageTrial) -> Result<PageTried, String> {
        self.asked.lock().unwrap().push(trial);
        self.answer.lock().unwrap().clone()
    }
}

fn png() -> Vec<u8> {
    base64::engine::general_purpose::STANDARD
        .decode(PNG)
        .unwrap()
}

/// A desk whose apps are in `<home>/data/apps`, with the shell given, the desk granted app:manage.
fn desk(tag: &str, shell: Option<Arc<Shell>>) -> (Core, PathBuf) {
    let home = home(tag);
    let apps = home.join("data/apps");
    fs::create_dir_all(&apps).unwrap();
    let core = Core::new(roots(&home)).with_market_dir(apps);
    if let Some(shell) = shell {
        core.set_page_trials(Some(shell));
    }
    grant(&core, "desk", app_manage());
    (core, home.join("data/builds"))
}

fn params(files: Value) -> Value {
    json!({ "app": APP, "files": files, "width": 480, "height": 560, "scope": app_manage() })
}

fn page() -> Value {
    json!([
        { "path": "index.html", "text": "<!doctype html><p>0</p>" },
        { "path": "ui/app.js", "text": "1" }
    ])
}

#[test]
fn a_trial_is_the_shells_report_and_picture_and_the_picture_is_kept() {
    let shell = Shell::painted(r#"{"problems":[],"blank":false,"answers":["add-one"]}"#);
    let (core, builds) = desk("trial", Some(shell.clone()));
    let tried = call(&core, "desk", "app.trial", params(page())).unwrap();
    let kept = builds.join(".pictures/local.counter.png");
    assert_eq!(
        tried,
        json!({ "app": APP, "report": { "problems": [], "blank": false, "answers": ["add-one"] },
            "image": PNG, "width": 2, "height": 1, "picture": kept.display().to_string() })
    );
    assert_eq!(fs::read(&kept).unwrap(), png());
    // The shell opened the page among the files, at the size given, with every file as it is.
    let asked = shell.asked.lock().unwrap().clone();
    assert_eq!(asked.len(), 1);
    assert_eq!(
        (asked[0].app.as_str(), asked[0].entry.as_str()),
        (APP, "index.html")
    );
    assert_eq!((asked[0].width, asked[0].height), (480, 560));
    assert_eq!(
        asked[0].files,
        [
            ("index.html".to_owned(), b"<!doctype html><p>0</p>".to_vec()),
            ("ui/app.js".to_owned(), b"1".to_vec())
        ]
    );
    // A second trial replaces the picture, and leaves nothing half written beside it.
    *shell.answer.lock().unwrap() = Ok(PageTried {
        png: Some(vec![1, 2, 3]),
        width: 1,
        height: 1,
        ..PageTried::default()
    });
    call(&core, "desk", "app.trial", params(page())).unwrap();
    assert_eq!(fs::read(&kept).unwrap(), [1, 2, 3]);
    let names: Vec<_> = fs::read_dir(builds.join(".pictures"))
        .unwrap()
        .map(|e| e.unwrap().file_name())
        .collect();
    assert_eq!(names, ["local.counter.png"]);
}

#[test]
fn a_page_that_said_nothing_or_nonsense_has_no_report_and_one_that_painted_nothing_no_picture() {
    for said in [None, Some("[1]"), Some("not json"), Some("\"done\"")] {
        let shell = Shell::answering(Ok(PageTried {
            report: said.map(str::to_owned),
            unloaded: Some("net::ERR_FILE_NOT_FOUND".to_owned()),
            ..PageTried::default()
        }));
        let (core, builds) = desk("trial-silent", Some(shell));
        let tried = call(&core, "desk", "app.trial", params(page())).unwrap();
        assert_eq!(
            tried,
            json!({ "app": APP, "unloaded": "net::ERR_FILE_NOT_FOUND", "width": 1, "height": 1 }),
            "{said:?}"
        );
        assert!(!builds.join(".pictures").exists());
    }
}

#[test]
fn it_needs_app_manage_and_opens_only_apps_inside_local() {
    let shell = Shell::painted("{}");
    let (core, _) = desk("trial-perm", Some(shell.clone()));
    let refused = call(&core, "example.app", "app.trial", params(page())).unwrap_err();
    assert_eq!(refused.code, ErrorCode::PermissionDenied, "{refused:?}");
    let mut other = params(page());
    other["app"] = json!("endue.notes");
    let refused = call(&core, "desk", "app.trial", other).unwrap_err();
    assert_eq!(refused.code, ErrorCode::InvalidParams, "{refused:?}");
    assert!(refused.message.contains("local."), "{}", refused.message);
    assert!(shell.asked.lock().unwrap().is_empty(), "nothing was opened");
}

#[test]
fn the_page_must_be_among_the_files_and_the_files_within_the_limit() {
    let shell = Shell::painted("{}");
    let (core, _) = desk("trial-limits", Some(shell.clone()));
    let mut named = params(page());
    named["entry"] = json!("other.html");
    let refused = call(&core, "desk", "app.trial", named).unwrap_err();
    assert_eq!(refused.code, ErrorCode::InvalidParams, "{refused:?}");
    assert!(
        refused.message.contains("other.html"),
        "{}",
        refused.message
    );
    let half = "x".repeat(TRIAL_MAX / 2);
    let big = json!([
        { "path": "index.html", "text": half },
        { "path": "a.js", "text": format!("{half}y") }
    ]);
    let refused = call(&core, "desk", "app.trial", params(big)).unwrap_err();
    assert_eq!(refused.code, ErrorCode::InvalidParams, "{refused:?}");
    // At the limit it opens, and a page named among nested files opens too.
    let at = json!([
        { "path": "index.html", "text": half },
        { "path": "ui/page.html", "text": half }
    ]);
    let mut nested = params(at);
    nested["entry"] = json!("ui/page.html");
    call(&core, "desk", "app.trial", nested).unwrap();
    assert_eq!(shell.asked.lock().unwrap()[0].entry, "ui/page.html");
    // The spec's own limits hold before the core reads anything.
    let mut tiny = params(page());
    tiny["width"] = json!(10);
    assert!(call(&core, "desk", "app.trial", tiny).is_err());
    let mut away = params(page());
    away["entry"] = json!("../index.html");
    assert!(call(&core, "desk", "app.trial", away).is_err());
    let outside = json!([{ "path": "../index.html", "text": "x" }]);
    assert!(call(&core, "desk", "app.trial", params(outside)).is_err());
    let twice =
        json!([{ "path": "index.html", "text": "a" }, { "path": "index.html", "text": "b" }]);
    assert!(call(&core, "desk", "app.trial", params(twice)).is_err());
    let script = json!([{ "path": "index.js", "text": "x" }]);
    let mut not_a_page = params(script);
    not_a_page["entry"] = json!("index.js");
    assert!(call(&core, "desk", "app.trial", not_a_page).is_err());
    assert!(call(&core, "desk", "app.trial", params(json!([]))).is_err());
    assert_eq!(
        shell.asked.lock().unwrap().len(),
        1,
        "only the page at the limit opened"
    );
}

#[test]
fn a_shell_that_fails_is_an_internal_error_and_a_desk_without_one_unsupported() {
    let shell = Shell::answering(Err("the page's browser did not open".to_owned()));
    let (core, _) = desk("trial-failed", Some(shell));
    let failed = call(&core, "desk", "app.trial", params(page())).unwrap_err();
    assert_eq!(failed.code, ErrorCode::Internal, "{failed:?}");
    assert!(
        failed.message.contains("did not open"),
        "{}",
        failed.message
    );
    let (none, _) = desk("trial-none", None);
    let unsupported = call(&none, "desk", "app.trial", params(page())).unwrap_err();
    assert_eq!(unsupported.code, ErrorCode::Unsupported, "{unsupported:?}");
}

#[test]
fn the_picture_goes_with_the_apps_build_and_alone_after_seven_days() {
    let shell = Shell::painted("{}");
    let (core, builds) = desk("trial-goes", Some(shell));
    call(&core, "desk", "app.trial", params(page())).unwrap();
    let kept = builds.join(".pictures/local.counter.png");
    assert!(kept.exists());
    let dropped = call(
        &core,
        "desk",
        "app.build.drop",
        json!({ "app": APP, "scope": app_manage() }),
    )
    .unwrap();
    assert_eq!(dropped["dropped"], json!(false), "there was no build");
    assert!(!kept.exists(), "the picture went with the app's build");
    // A picture no build names stays a week after its trial, then the sweep at the start takes it.
    call(&core, "desk", "app.trial", params(page())).unwrap();
    core.sweep_builds();
    assert!(kept.exists());
    let old = std::time::SystemTime::now() - std::time::Duration::from_secs(8 * 24 * 60 * 60);
    fs::File::options()
        .write(true)
        .open(&kept)
        .unwrap()
        .set_modified(old)
        .unwrap();
    core.sweep_builds();
    assert!(!kept.exists());
    assert!(
        builds.join(".pictures").exists(),
        "the folder itself is no stray"
    );
}

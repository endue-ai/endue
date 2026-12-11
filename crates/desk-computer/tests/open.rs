//! Opening a document in an app (ADR 0477): a document opens in its default app or the app named;
//! a program, a folder, a link or a missing file is refused before the guard is asked, and the
//! fake records no open.

use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::sync::atomic::{AtomicUsize, Ordering};

use desk_computer::fake::{Call, FakeComputer};
use desk_computer::open::{Open, Opener};
use desk_computer::{Action, Computer, Control, ErrorCode, Verdict};

mod support;
use support::{PID, app, notes};

/// A fresh folder for one test.
fn folder(name: &str) -> PathBuf {
    let dir = std::env::temp_dir().join(format!("desk-open-{}-{name}", std::process::id()));
    let _ = fs::remove_dir_all(&dir);
    fs::create_dir_all(&dir).unwrap();
    dir
}

fn file(dir: &Path, name: &str) -> PathBuf {
    let path = dir.join(name);
    fs::write(&path, b"hello").unwrap();
    path
}

fn numbers() -> Opener {
    Opener {
        name: "Numbers".to_owned(),
        bundle_id: "com.apple.Numbers".to_owned(),
        path: None,
    }
}

fn fake() -> Arc<FakeComputer> {
    Arc::new(
        FakeComputer::new()
            .with_tree(PID, notes())
            .with_apps(vec![app(PID, "com.apple.Notes")])
            .with_installed(vec![
                app(0, "com.apple.Numbers"),
                app(0, "com.microsoft.Excel"),
            ])
            .with_default_app("xlsx", "com.apple.Numbers"),
    )
}

/// Open `path` in Numbers through a control whose guard counts what it was shown.
fn open(
    path: &Path,
) -> (
    Result<desk_computer::Done, desk_computer::Error>,
    usize,
    Vec<Call>,
) {
    let fake = fake();
    let asked = Arc::new(AtomicUsize::new(0));
    let seen = Arc::clone(&asked);
    let guard = move |_: &Action| {
        seen.fetch_add(1, Ordering::SeqCst);
        Verdict::Allow
    };
    let control = Control::new(fake.clone(), guard);
    let done = control.act(Action::Open(Open {
        file: path.to_path_buf(),
        app: numbers(),
    }));
    (done, asked.load(Ordering::SeqCst), fake.calls())
}

#[test]
fn programs_are_refused_by_type() {
    let dir = folder("types");
    let kinds = [
        "command",
        "sh",
        "tool",
        "scpt",
        "applescript",
        "workflow",
        "jar",
        "exe",
        "msi",
        "bat",
        "cmd",
        "ps1",
        "vbs",
        "desktop",
        "AppImage",
        "lnk",
        "url",
        "webloc",
        "inetloc",
        "terminal",
        "dmg",
        "iso",
        "pkg",
        "mpkg",
        "deb",
        "rpm",
    ];
    for kind in kinds {
        let path = file(&dir, &format!("thing.{kind}"));
        let (done, asked, calls) = open(&path);
        let error = done.expect_err(kind);
        assert_eq!(error.code, ErrorCode::PermissionDenied, "{kind}: {error:?}");
        assert!(
            error.message.contains("never a program"),
            "{kind}: {}",
            error.message
        );
        assert_eq!(asked, 0, "{kind}: the guard was asked");
        assert!(!calls.iter().any(|c| matches!(c, Call::Open(_))), "{kind}");
    }
    let bundle = dir.join("Thing.app");
    fs::create_dir_all(bundle.join("Contents/MacOS")).unwrap();
    let (done, asked, _) = open(&bundle);
    let error = done.unwrap_err();
    assert_eq!(error.code, ErrorCode::PermissionDenied);
    assert_eq!(asked, 0);
    let _ = fs::remove_dir_all(dir);
}

#[cfg(unix)]
#[test]
fn programs_are_refused_by_the_executable_bit() {
    use std::os::unix::fs::PermissionsExt;
    let dir = folder("exec");
    let report = file(&dir, "report.txt");
    fs::set_permissions(&report, fs::Permissions::from_mode(0o744)).unwrap();
    let (done, asked, _) = open(&report);
    let error = done.unwrap_err();
    assert_eq!(error.code, ErrorCode::PermissionDenied);
    assert!(error.message.contains("executable"), "{}", error.message);
    assert_eq!(asked, 0);
    fs::set_permissions(&report, fs::Permissions::from_mode(0o644)).unwrap();
    let (done, asked, calls) = open(&report);
    assert_eq!(done.unwrap().app.unwrap().name, "Numbers");
    assert_eq!(asked, 1);
    assert!(calls.iter().any(|c| matches!(c, Call::Open(_))));
    let _ = fs::remove_dir_all(dir);
}

#[test]
fn links_folders_and_missing_files_are_refused() {
    let dir = folder("links");
    let target = file(&dir, "budget.xlsx");
    #[cfg(unix)]
    {
        let link = dir.join("link.xlsx");
        std::os::unix::fs::symlink(&target, &link).unwrap();
        let error = open(&link).0.unwrap_err();
        assert_eq!(error.code, ErrorCode::PermissionDenied);
        assert!(error.message.contains("a link"), "{}", error.message);
    }
    let error = open(&dir).0.unwrap_err();
    assert_eq!(error.code, ErrorCode::PermissionDenied);
    assert!(error.message.contains("a folder"), "{}", error.message);
    let error = open(&dir.join("gone.xlsx")).0.unwrap_err();
    assert_eq!(error.code, ErrorCode::NotFound);
    let error = open(Path::new("budget.xlsx")).0.unwrap_err();
    assert_eq!(error.code, ErrorCode::InvalidParams);
    assert!(open(&target).0.is_ok(), "the file itself opens");
    let _ = fs::remove_dir_all(dir);
}

#[test]
fn the_fake_opens_a_document_in_the_default_or_the_named_app() {
    let dir = folder("fake");
    let budget = file(&dir, "budget.xlsx");
    let fake = fake();
    let by_default = fake.opener(&budget, None).unwrap();
    assert_eq!(by_default.bundle_id, "com.apple.Numbers");
    assert_eq!(by_default.name, "Numbers");
    let named = fake.opener(&budget, Some("com.microsoft.Excel")).unwrap();
    assert_eq!(named.name, "Excel");
    let missing = fake
        .opener(&budget, Some("com.example.Nothing"))
        .unwrap_err();
    assert_eq!(missing.code, ErrorCode::NotFound);
    let unknown = fake.opener(&file(&dir, "notes.qqq"), None).unwrap_err();
    assert_eq!(unknown.code, ErrorCode::NotFound);

    let control = Control::new(fake.clone(), support::allow);
    let done = control
        .act(Action::Open(Open {
            file: budget.clone(),
            app: named,
        }))
        .unwrap();
    let opened = done.app.unwrap();
    assert_eq!(opened.bundle_id.as_deref(), Some("com.microsoft.Excel"));
    assert!(opened.active);
    assert!(
        done.summary
            .starts_with(&format!("open {} in Excel", budget.display())),
        "{}",
        done.summary
    );
    let opens: Vec<_> = fake
        .calls()
        .into_iter()
        .filter_map(|c| match c {
            Call::Open(open) => Some(open),
            _ => None,
        })
        .collect();
    assert_eq!(opens.len(), 1);
    assert_eq!(opens[0].file, budget);
    let _ = fs::remove_dir_all(dir);
}

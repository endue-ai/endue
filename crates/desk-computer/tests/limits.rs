//! What computer use starts and opens (ADR 0694): a launch by path starts only a bundle in the
//! system's application folders, Linux reads desktop entries only from the system's and the
//! person's folders, Windows starts no shell or script host, and a document never opens as a
//! script, an installer, or in an app that runs what it opens. Each refusal comes before the guard
//! is asked, and the fake records nothing.

use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::sync::atomic::{AtomicUsize, Ordering};

use desk_computer::apps::{
    Launch, MAC_APP_FOLDERS, check_app_folder, check_app_folder_in, in_folders, linux_entry_dirs,
    mac_app_folders, shell_program,
};
use desk_computer::fake::{Call, FakeComputer};
use desk_computer::open::{Open, Opener, check_opener};
use desk_computer::{Action, Control, Done, Error, ErrorCode, Verdict};

mod support;
use support::{PID, app, notes};

fn fake() -> Arc<FakeComputer> {
    Arc::new(
        FakeComputer::new()
            .with_tree(PID, notes())
            .with_apps(vec![app(PID, "com.apple.Notes")])
            .with_installed(vec![
                app(0, "com.apple.TextEdit"),
                app(0, "com.apple.Numbers"),
            ])
            .with_default_app("txt", "com.apple.TextEdit"),
    )
}

/// Run `action` through a control whose guard counts what it was shown.
fn act(action: Action) -> (Result<Done, Error>, usize, Vec<Call>) {
    let fake = fake();
    let asked = Arc::new(AtomicUsize::new(0));
    let seen = Arc::clone(&asked);
    let guard = move |_: &Action| {
        seen.fetch_add(1, Ordering::SeqCst);
        Verdict::Allow
    };
    let control = Control::new(fake.clone(), guard);
    let done = control.act(action);
    (done, asked.load(Ordering::SeqCst), fake.calls())
}

fn launch(path: &str) -> (Result<Done, Error>, usize, Vec<Call>) {
    act(Action::Launch(Launch::Path(path.to_owned())))
}

#[test]
fn a_bundle_outside_the_application_folders_is_refused() {
    for path in [
        "/Users/someone/Downloads/Thing.app",
        "/tmp/Thing.app",
        "/Users/someone/Applications/Thing.app",
        "/Users/someone/Downloads/Applications/Thing.app",
        "/Applications/../tmp/Thing.app",
        "/ApplicationsElsewhere/Thing.app",
        "/Volumes/Disk/Applications/Thing.app",
    ] {
        let (done, asked, calls) = launch(path);
        let error = done.expect_err(path);
        assert_eq!(error.code, ErrorCode::PermissionDenied, "{path}: {error:?}");
        assert!(
            error.message.contains("application folders"),
            "{path}: {}",
            error.message
        );
        assert_eq!(asked, 0, "{path}: the guard was asked");
        assert!(
            !calls.iter().any(|c| matches!(c, Call::Launch(_))),
            "{path}"
        );
    }
    let error = launch("relative/Thing.app").0.unwrap_err();
    assert_eq!(error.code, ErrorCode::InvalidParams);
}

#[test]
fn a_bundle_in_the_application_folders_launches() {
    let (done, asked, calls) = launch("/Applications/com.apple.TextEdit.app");
    let app = done.unwrap().app.unwrap();
    assert_eq!(app.bundle_id.as_deref(), Some("com.apple.TextEdit"));
    assert_eq!(asked, 1);
    assert!(calls.iter().any(|c| matches!(c, Call::Launch(_))));
    for path in [
        "/Applications/Utilities/Thing.app",
        "/System/Applications/Utilities/Terminal.app",
        "/System/Library/CoreServices/Finder.app",
        "/System/Volumes/Preboot/Cryptexes/App/System/Applications/Safari.app",
    ] {
        assert!(check_app_folder(Path::new(path)).is_ok(), "{path}");
    }
    for folder in MAC_APP_FOLDERS {
        assert!(
            !in_folders(Path::new(folder), MAC_APP_FOLDERS),
            "{folder} itself is not an app"
        );
    }
}

#[test]
fn an_app_in_the_persons_own_applications_folder_launches() {
    let home = Path::new("/Users/someone");
    for path in [
        "/Users/someone/Applications/Toolbox.app",
        "/Users/someone/Applications/Chrome Apps.localized/Docs.app",
    ] {
        assert!(
            check_app_folder_in(Path::new(path), Some(home)).is_ok(),
            "{path}"
        );
    }
    for path in [
        "/Users/someone/Downloads/Thing.app",
        "/Users/someone/Applications/../Downloads/Thing.app",
        "/Users/other/Applications/Thing.app",
        "/Users/someone/Applications",
    ] {
        let error = check_app_folder_in(Path::new(path), Some(home)).unwrap_err();
        assert_eq!(error.code, ErrorCode::PermissionDenied, "{path}");
    }
    assert!(mac_app_folders(Some(home)).contains(&home.join("Applications")));
    assert_eq!(
        mac_app_folders(Some(Path::new("relative"))).len(),
        MAC_APP_FOLDERS.len()
    );

    // Through `Control`, for the person running the test.
    let Some(home) = std::env::var_os("HOME").map(PathBuf::from) else {
        return;
    };
    let path = home
        .join("Applications/Toolbox.app")
        .to_string_lossy()
        .into_owned();
    let mut toolbox = app(0, "com.jetbrains.toolbox");
    toolbox.path = Some(path.clone());
    let fake = Arc::new(FakeComputer::new().with_installed(vec![toolbox]));
    let control = Control::new(fake.clone(), support::allow);
    let done = control.act(Action::Launch(Launch::Path(path))).unwrap();
    let launched = done.app.unwrap();
    assert_eq!(launched.bundle_id.as_deref(), Some("com.jetbrains.toolbox"));
    assert!(fake.calls().iter().any(|c| matches!(c, Call::Launch(_))));
}

#[test]
fn linux_reads_entries_only_from_the_system_and_the_person() {
    let home = PathBuf::from("/home/someone/.local/share");
    let shared = [
        "/usr/local/share",
        "/usr/share",
        "/var/lib/flatpak/exports/share",
        "/var/lib/snapd/desktop",
        "/home/someone/.local/share/flatpak/exports/share",
        "/tmp/share",
        "/opt/share",
        "relative/share",
        "/usr/../tmp/share",
    ]
    .map(PathBuf::from)
    .to_vec();
    let dirs = linux_entry_dirs(Some(home.clone()), shared);
    let expected: Vec<PathBuf> = [
        "/home/someone/.local/share",
        "/usr/local/share",
        "/usr/share",
        "/var/lib/flatpak/exports/share",
        "/var/lib/snapd/desktop",
    ]
    .map(PathBuf::from)
    .to_vec();
    assert_eq!(dirs, expected);
    assert!(linux_entry_dirs(Some(PathBuf::from("relative")), Vec::new()).is_empty());
}

#[test]
fn windows_starts_no_shell_or_script_host() {
    for shell in [
        "cmd",
        "cmd.exe",
        "PowerShell.exe",
        "pwsh",
        "wscript.exe",
        "cscript",
        "mshta.exe",
        "wsl",
        "bash.exe",
        "rundll32.exe",
        "msiexec",
        "python.exe",
    ] {
        assert!(shell_program(shell).is_some(), "{shell}");
    }
    for app in ["notepad.exe", "Code.exe", "wt.exe", "7zFM", "commander.exe"] {
        assert_eq!(shell_program(app), None, "{app}");
    }
}

fn opener(name: &str, bundle_id: &str) -> Opener {
    Opener {
        name: name.to_owned(),
        bundle_id: bundle_id.to_owned(),
        path: None,
    }
}

/// A fresh folder for one test.
fn folder(name: &str) -> PathBuf {
    let dir = std::env::temp_dir().join(format!("desk-limits-{}-{name}", std::process::id()));
    let _ = fs::remove_dir_all(&dir);
    fs::create_dir_all(&dir).unwrap();
    dir
}

fn document(dir: &Path, name: &str) -> PathBuf {
    let path = dir.join(name);
    fs::write(&path, b"hello").unwrap();
    path
}

fn open(file: &Path, app: Opener) -> (Result<Done, Error>, usize, Vec<Call>) {
    act(Action::Open(Open {
        file: file.to_path_buf(),
        app,
    }))
}

fn refused_before_the_guard(result: (Result<Done, Error>, usize, Vec<Call>), what: &str) -> Error {
    let (done, asked, calls) = result;
    let error = done.expect_err(what);
    assert_eq!(error.code, ErrorCode::PermissionDenied, "{what}: {error:?}");
    assert_eq!(asked, 0, "{what}: the guard was asked");
    assert!(!calls.iter().any(|c| matches!(c, Call::Open(_))), "{what}");
    error
}

#[test]
fn script_and_installer_types_are_refused() {
    let dir = folder("types");
    let kinds = [
        "py",
        "pyw",
        "rb",
        "pl",
        "php",
        "lua",
        "mjs",
        "cjs",
        "psd1",
        "inf",
        "run",
        "scf",
        "appref-ms",
        "settingcontent-ms",
        "mobileconfig",
        "msp",
        "apk",
        "xpi",
        "vsix",
        "flatpak",
        "dylib",
        "dll",
        "so",
    ];
    for kind in kinds {
        let path = document(&dir, &format!("thing.{kind}"));
        let error =
            refused_before_the_guard(open(&path, opener("TextEdit", "com.apple.TextEdit")), kind);
        assert!(
            error.message.contains("never a program"),
            "{kind}: {}",
            error.message
        );
    }
    let _ = fs::remove_dir_all(dir);
}

#[test]
fn an_app_that_runs_what_it_opens_is_refused() {
    let dir = folder("runners");
    let notes = document(&dir, "notes.txt");
    let runners = [
        opener("Terminal", "com.apple.Terminal"),
        opener("iTerm", "com.googlecode.iterm2"),
        opener("Script Editor", "com.apple.ScriptEditor2"),
        opener("Automator", "com.apple.Automator"),
        opener("Shortcuts", "com.apple.shortcuts"),
        opener("Installer", "com.apple.installer"),
        opener("Python Launcher", "org.python.PythonLauncher"),
        opener("Warp", "dev.warp.Warp-Stable"),
        opener("Ghostty", "com.mitchellh.ghostty"),
        opener("Console", "org.gnome.Console"),
        opener("Konsole", "org.kde.konsole"),
        opener("Terminal", "org.gnome.Terminal"),
        opener("Command Prompt", "cmd.exe"),
        opener("Windows PowerShell", "powershell.exe"),
        opener("Windows Terminal", "wt.exe"),
        opener("Windows Script Host", "wscript.exe"),
    ];
    for runner in runners {
        let what = runner.bundle_id.clone();
        assert!(check_opener(&runner).is_err(), "{what}");
        let error = refused_before_the_guard(open(&notes, runner), &what);
        assert!(
            error.message.contains("runs what it opens"),
            "{what}: {}",
            error.message
        );
    }
    let _ = fs::remove_dir_all(dir);
}

#[test]
fn a_document_opens() {
    let dir = folder("document");
    let notes = document(&dir, "notes.txt");
    for viewer in [
        opener("TextEdit", "com.apple.TextEdit"),
        opener("Numbers", "com.apple.Numbers"),
        opener("Console", "com.apple.Console"),
        opener("Notepad", "notepad.exe"),
        opener("Text Editor", "org.gnome.TextEditor"),
    ] {
        assert!(check_opener(&viewer).is_ok(), "{}", viewer.bundle_id);
    }
    let (done, asked, calls) = open(&notes, opener("TextEdit", "com.apple.TextEdit"));
    let opened = done.unwrap().app.unwrap();
    assert_eq!(opened.bundle_id.as_deref(), Some("com.apple.TextEdit"));
    assert_eq!(asked, 1);
    assert_eq!(
        calls.iter().filter(|c| matches!(c, Call::Open(_))).count(),
        1
    );
    let _ = fs::remove_dir_all(dir);
}

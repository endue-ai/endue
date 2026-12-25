//! Native apps (#59, ADR 0154): kind `native` names a program per OS. The core loads such an app
//! only with a program for this OS that is there; it says what starting it runs; it starts the
//! process with its two connections, and the bridge connection calls as that app, whatever the
//! process says; the process's end is a death unless the desk asked it to stop, and one that does
//! not stop within its grace is killed. The fixtures start with POSIX shell scripts on Unix and
//! cmd scripts on Windows, and use Rust for the connections' I/O (a socket pair on Unix, named pipes
//! on Windows, ADR 0494).

use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use desk_bridge::AppStatus;
use desk_core::native;
use desk_core::{Core, Roots};
use serde_json::json;

#[cfg(any(unix, windows))]
#[path = "native_app/fixture.rs"]
mod native_fixture;

const ID: &str = "example.native-test";

/// The program's path in the app's folder, and the first line of its script.
#[cfg(not(windows))]
const PROGRAM: (&str, &str) = ("bin/app", "#!/bin/sh");
#[cfg(windows)]
const PROGRAM: (&str, &str) = ("bin/app.cmd", "@echo off");
/// A script that exits with 3.
#[cfg(not(windows))]
const EXIT_3: &str = "exit 3";
#[cfg(windows)]
const EXIT_3: &str = "exit /b 3";
/// A script that says it started and never stops by itself.
#[cfg(not(windows))]
const STUBBORN: &str = ": > started; trap '' TERM; while :; do sleep 1; done";
#[cfg(windows)]
const STUBBORN: &str = "type nul > started\r\n:again\r\nping -n 2 127.0.0.1 > nul\r\ngoto again";

static COUNTER: AtomicU64 = AtomicU64::new(0);

fn temp_dir(tag: &str) -> PathBuf {
    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap()
        .as_nanos();
    let n = COUNTER.fetch_add(1, Ordering::SeqCst);
    let dir = std::env::temp_dir().join(format!(
        "desk-native-{tag}-{}-{nanos}-{n}",
        std::process::id()
    ));
    fs::create_dir_all(&dir).unwrap();
    dir
}

/// A native app folder in `parent` whose program for `platform` is `PROGRAM`, holding
/// `script` when given; it declares `ui:notify`, a setting of its own, and that its program may
/// run unconfined (ADR 0590): the fixtures run this test binary, outside the app's folder, and
/// write into the folder. `confine_runs_macos.rs` starts one confined.
fn app(parent: &Path, platform: &str, script: Option<&str>) -> PathBuf {
    let dir = parent.join("native-test");
    fs::create_dir_all(dir.join("bin")).unwrap();
    let manifest = json!({ "id": ID, "version": "0.1.0", "kind": "native",
        "native": { "binaries": { platform: PROGRAM.0 }, "args": ["--hello"], "graceMs": 300 },
        "surfaces": [{ "id": "main", "title": "Native test", "placement": "center" }],
        "permissions": [{ "permission": "ui:notify" }, unconfined()],
        "contributes": { "settings": {
            "example.native-test.speed": { "kind": "number", "default": 1.5 } } } });
    fs::write(dir.join("app.json"), manifest.to_string()).unwrap();
    if let Some(script) = script {
        let program = dir.join(PROGRAM.0);
        let line = if cfg!(windows) { "\r\n" } else { "\n" };
        fs::write(&program, format!("{}{line}{script}{line}", PROGRAM.1)).unwrap();
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            fs::set_permissions(&program, fs::Permissions::from_mode(0o755)).unwrap();
        }
    }
    dir
}

/// What lets the app's program run unconfined.
fn unconfined() -> serde_json::Value {
    json!({ "permission": "proc:spawn", "commands": [PROGRAM.0], "unconfined": true })
}

fn core(home: &Path) -> Arc<Core> {
    Arc::new(Core::new(Roots {
        home: home.to_owned(),
    }))
}

#[test]
fn a_native_app_loads_with_its_program_for_this_os_and_says_what_starting_it_runs() {
    let home = temp_dir("launch");
    let dir = app(&home, native::platform(), Some("exit 0"));
    let core = core(&home);
    let info = core.install_app(&dir, false);
    assert_eq!(
        (info.status, info.error.as_deref()),
        (AppStatus::Ready, None)
    );
    let launch = core.native_launch(ID).expect("a ready native app starts");
    assert_eq!(launch.app, ID);
    assert_eq!(launch.program, dir.join(PROGRAM.0));
    assert!(
        fs::read_to_string(&launch.program)
            .unwrap()
            .starts_with(PROGRAM.1),
        "fixture scripts run with the platform's shell"
    );
    assert_eq!(launch.dir, dir);
    assert_eq!(launch.args, vec!["--hello".to_owned()]);
    assert_eq!(launch.grace, Duration::from_millis(300));
    assert!(core.native_launch("example.other").is_err(), "no such app");
}

#[test]
fn a_native_app_without_a_program_for_this_os_or_with_a_missing_one_does_not_load() {
    let home = temp_dir("other-os");
    let other = if native::platform() == "linux-x86_64" {
        "windows-x86_64"
    } else {
        "linux-x86_64"
    };
    let foreign = core(&home).install_app(&app(&home, other, Some("exit 0")), false);
    assert_eq!(foreign.status, AppStatus::Failed);
    assert!(
        foreign
            .error
            .as_deref()
            .is_some_and(|e| e.contains(native::platform())),
        "{foreign:?}"
    );
    let home = temp_dir("missing");
    let missing = core(&home).install_app(&app(&home, native::platform(), None), false);
    assert_eq!(missing.status, AppStatus::Failed);
    assert!(
        missing
            .error
            .as_deref()
            .is_some_and(|e| e.contains("does not exist")),
        "{missing:?}"
    );
}

#[test]
fn a_ui_app_is_no_native_app() {
    let home = temp_dir("ui");
    let dir = home.join("hello");
    fs::create_dir_all(dir.join("ui")).unwrap();
    let manifest = json!({ "id": "example.hello-ui", "version": "0.1.0", "kind": "ui",
        "entry": "ui/index.html" });
    fs::write(dir.join("app.json"), manifest.to_string()).unwrap();
    fs::write(dir.join("ui/index.html"), "<p>hi</p>").unwrap();
    let core = core(&home);
    assert_eq!(core.install_app(&dir, false).status, AppStatus::Ready);
    assert!(core.native_launch("example.hello-ui").is_err());
}

#[cfg(any(unix, windows))]
mod process {
    use super::*;
    use std::io::{BufRead, BufReader};
    use std::sync::mpsc;
    use std::time::Instant;

    use desk_core::native::Exit;
    use serde_json::Value;

    /// Start the app whose program is `script`; its end comes on the channel.
    fn start(
        tag: &str,
        script: &str,
    ) -> (
        native::NativeProcess,
        mpsc::Receiver<native::Ended>,
        PathBuf,
    ) {
        let home = temp_dir(tag);
        let dir = app(&home, native::platform(), Some(script));
        let core = core(&home);
        assert_eq!(core.install_app(&dir, false).status, AppStatus::Ready);
        core.grant(ID, serde_json::from_value(unconfined()).unwrap());
        let launch = core.native_launch(ID).unwrap();
        let (tx, rx) = mpsc::channel();
        // The child can inherit sockets above descriptor 9 even when the tests run serially.
        #[cfg(unix)]
        let occupied: Vec<_> = (0..10)
            .map(|_| fs::File::open("/dev/null").unwrap())
            .collect();
        #[cfg(not(unix))]
        let occupied: Vec<fs::File> = Vec::new();
        let extra = native_fixture::environment(tag);
        let process = native::NativeProcess::start(&core, &launch, &extra, move |ended| {
            let _ = tx.send(ended);
        })
        .expect("the program starts");
        drop(occupied);
        (process, rx, dir)
    }

    fn ended(rx: &mpsc::Receiver<native::Ended>) -> native::Ended {
        rx.recv_timeout(Duration::from_secs(10))
            .expect("the process ended")
    }

    /// Wait until the program in `dir` runs: it writes `started` first. A new program's first start
    /// can take a while on macOS, which checks it.
    fn running(dir: &Path) {
        let until = Instant::now() + Duration::from_secs(10);
        while !dir.join("started").exists() {
            assert!(Instant::now() < until, "the program never started");
            std::thread::sleep(Duration::from_millis(10));
        }
    }

    /// The bridge answers, as the process wrote them to `out` (one per line).
    fn answers(dir: &Path) -> Vec<Value> {
        let text = fs::read_to_string(dir.join("out")).unwrap_or_default();
        text.lines()
            .map(|line| serde_json::from_str(line).unwrap())
            .collect()
    }

    #[test]
    fn the_bridge_connection_calls_as_the_app_and_cannot_become_anyone_else() {
        // Its own setting needs no permission; fs.read is not declared; socket.agent is the CLI's.
        let (_process, rx, dir) = start("bridge", native_fixture::RUN);
        let end = ended(&rx);
        assert_eq!((end.exit, end.asked), (Exit::Code(0), false));
        let answers = answers(&dir);
        assert_eq!(answers.len(), 3, "{answers:?}");
        assert_eq!(answers[0]["id"], 1);
        assert_eq!(answers[0]["result"]["value"], 1.5, "its own setting");
        assert_eq!(answers[1]["ok"], false, "an app never becomes an agent");
        assert_eq!(answers[2]["ok"], false, "fs:read is not in its manifest");
        let env = fs::read_to_string(dir.join("env"))
            .expect("the fixture wrote its relative output in the app directory");
        assert!(
            env.trim() == format!("{ID} --hello"),
            "the fixture output should contain only the app ID and argument"
        );
    }

    #[test]
    fn the_surface_connection_reaches_the_process() {
        let (mut process, rx, dir) = start("surface", native_fixture::RUN);
        let surface = process
            .take_surface()
            .expect("the desk's end of the surface connection");
        use std::io::Write;
        (&surface)
            .write_all(b"{\"type\":\"show\",\"surface\":\"main.example-native--test\"}\n")
            .unwrap();
        let mut line = String::new();
        BufReader::new(&surface).read_line(&mut line).unwrap();
        assert!(line.contains("\"ready\""), "{line}");
        assert_eq!(ended(&rx).exit, Exit::Code(0));
        assert!(
            fs::read_to_string(dir.join("got"))
                .unwrap()
                .contains("\"show\"")
        );
        assert!(process.pid() > 0);
    }

    #[test]
    fn a_process_that_ends_by_itself_died_and_one_asked_to_stop_did_not() {
        let (_process, rx, _) = start("exits", EXIT_3);
        let end = ended(&rx);
        assert_eq!((end.exit, end.asked), (Exit::Code(3), false));
        // It stops when its connections close: read waits for the end of the surface connection.
        let (process, rx, dir) = start("stops", native_fixture::RUN);
        running(&dir);
        process.stop();
        let end = ended(&rx);
        assert_eq!((end.exit, end.asked), (Exit::Code(0), true));
    }

    #[test]
    fn a_process_that_does_not_stop_within_its_grace_is_killed() {
        let (process, rx, dir) = start("stubborn", STUBBORN);
        running(&dir);
        let asked = Instant::now();
        process.stop();
        let end = ended(&rx);
        // Windows terminates the process's job, which reads as a kill too.
        assert_eq!((end.exit, end.asked), (Exit::Signal(9), true));
        let took = asked.elapsed();
        assert!(
            took >= Duration::from_millis(250) && took < Duration::from_secs(5),
            "killed after its 300 ms grace, not before: {took:?}"
        );
    }
}

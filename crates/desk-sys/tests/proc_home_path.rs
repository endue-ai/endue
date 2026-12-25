//! A spawn's own PATH may name a folder under the person's home folder with `~/` (#1009): the
//! program is looked for there, and the child gets the folder written out. A relative entry is
//! still ignored.
//!
//! The home folder is the desk's, so this test binary runs again as the desk, with `HOME` set to a
//! temporary folder and the system's short PATH (a desk opened from the Dock). Only that child gets
//! them: this process's environment never changes, so the tests here cannot race over it.
#![cfg(all(unix, feature = "proc"))]

use std::collections::BTreeMap;
use std::os::unix::fs::PermissionsExt as _;
use std::path::{Path, PathBuf};
use std::sync::mpsc;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use desk_sys::ErrorCode;
use desk_sys::proc::{Event, PtySize, SpawnOptions, Stream, spawn};

/// The program the desk role spawns, the PATH it gives that spawn, and whether in a PTY.
const PROGRAM: &str = "DESK_SYS_TEST_PROGRAM";
const SPAWN_PATH: &str = "DESK_SYS_TEST_SPAWN_PATH";
const IN_PTY: &str = "DESK_SYS_TEST_IN_PTY";
const WAIT: Duration = Duration::from_secs(30);

/// The desk: spawns `PROGRAM` with `SPAWN_PATH` as its PATH and prints what the program wrote, or
/// the error's code. It acts only when the parent names a program.
#[test]
fn proc_home_path_desk() {
    let Ok(program) = std::env::var(PROGRAM) else {
        return;
    };
    let options = SpawnOptions {
        program,
        env: BTreeMap::from([(
            "PATH".to_owned(),
            std::env::var(SPAWN_PATH).unwrap_or_default(),
        )]),
        pty: std::env::var_os(IN_PTY).map(|_| PtySize {
            cols: 200,
            rows: 24,
        }),
        ..SpawnOptions::default()
    };
    let (sender, events) = mpsc::channel();
    match spawn(&options, move |event| {
        let _ = sender.send(event);
    }) {
        Ok(_process) => {
            let deadline = Instant::now() + WAIT;
            let mut stdout = String::new();
            while let Ok(event) = events.recv_timeout(deadline - Instant::now()) {
                match event {
                    Event::Output {
                        stream: Stream::Stdout | Stream::Pty,
                        data,
                    } => stdout.push_str(&String::from_utf8_lossy(&data)),
                    Event::Output { .. } => {}
                    Event::Exit(_) => break,
                }
            }
            println!("ran:{}", stdout.trim_end());
        }
        Err(err) => println!("error:{:?}", err.code),
    }
    std::process::exit(0);
}

/// What the desk printed, run with `home` as its home folder and only the system's folders on PATH.
fn as_desk(home: &Path, program: &str, spawn_path: &str, in_pty: bool) -> String {
    let mut desk = std::process::Command::new(std::env::current_exe().unwrap());
    desk.args(["proc_home_path_desk", "--nocapture", "--test-threads=1"])
        .env("HOME", home)
        .env("PATH", "/usr/bin:/bin")
        .env(PROGRAM, program)
        .env(SPAWN_PATH, spawn_path);
    if in_pty {
        desk.env(IN_PTY, "1");
    }
    let out = desk.output().unwrap();
    String::from_utf8_lossy(&out.stdout).into_owned()
}

/// A fresh folder under the system's temporary folder.
fn folder(what: &str) -> PathBuf {
    let stamp = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap()
        .as_nanos();
    let dir = std::env::temp_dir().join(format!("desk-sys-{what}-{}-{stamp}", std::process::id()));
    std::fs::create_dir_all(&dir).unwrap();
    dir
}

/// A shell script that prints the PATH it was started with.
fn script(path: &Path) {
    std::fs::create_dir_all(path.parent().unwrap()).unwrap();
    std::fs::write(path, "#!/bin/sh\necho \"path:$PATH\"\n").unwrap();
    std::fs::set_permissions(path, std::fs::Permissions::from_mode(0o755)).unwrap();
}

#[test]
fn a_tilde_entry_in_the_spawn_path_is_under_home() {
    let home = folder("home");
    let bin = home.join(".local").join("bin");
    let name = format!("desk-sys-home-{}", std::process::id());
    script(&bin.join(&name));

    for in_pty in [false, true] {
        let out = as_desk(&home, &name, "/usr/bin:~/.local/bin", in_pty);
        assert!(
            out.contains(&format!("ran:path:/usr/bin:{}", bin.display())),
            "found under home, and the child sees the folder written out (pty: {in_pty}): {out}"
        );
    }
    // Without the home folder's entry the program is not there: the desk's PATH lacks it.
    let out = as_desk(&home, &name, "/usr/bin", false);
    assert!(out.contains("error:NotFound"), "{out}");
    let _ = std::fs::remove_dir_all(&home);
}

#[test]
fn a_relative_entry_is_still_ignored() {
    let dir = folder("relative");
    let name = format!("desk-sys-relative-{}", std::process::id());
    script(&dir.join("bin").join(&name));
    let options = SpawnOptions {
        program: name.clone(),
        cwd: Some(dir.clone()),
        env: BTreeMap::from([("PATH".to_owned(), "bin".to_owned())]),
        ..SpawnOptions::default()
    };
    let err = spawn(&options, |_| {})
        .err()
        .expect("a relative folder is not looked in");
    assert_eq!(err.code, ErrorCode::NotFound, "{err}");
    // Nor is a `~` that names another person's home folder, or one without the slash.
    for path in ["~nobody/bin", "~bin"] {
        let out = as_desk(&dir, &name, path, false);
        assert!(out.contains("error:NotFound"), "{path}: {out}");
    }
    let _ = std::fs::remove_dir_all(&dir);
}

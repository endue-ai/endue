//! A spawn can carry a confinement (ADR 0505, ADR 0590): on macOS the program then runs under the
//! system sandbox, reading and writing only what its policy grants, in pipes and in a PTY alike.
//! Where the system cannot confine a process, a spawn that carries a confinement is `unsupported`,
//! never started with the OS user's rights instead; one without runs as before.

use std::path::PathBuf;
use std::sync::Arc;
use std::sync::mpsc;
use std::time::Duration;

use desk_confine::{Confine, OnRefusal, Policy};
use desk_sys::proc::{Event, SpawnOptions, spawn};

fn folder(tag: &str) -> PathBuf {
    let dir = std::env::temp_dir().join(format!("desk-proc-confined-{tag}-{}", std::process::id()));
    std::fs::create_dir_all(&dir).unwrap();
    dir.canonicalize().unwrap()
}

fn confine(read: &str, write: &str) -> Confine {
    let quiet: OnRefusal = Arc::new(|_| {});
    Confine {
        policy: Policy {
            read: vec![format!("{read}/**")],
            write: vec![format!("{write}/**")],
            ..Policy::default()
        },
        home: std::env::home_dir().unwrap(),
        on_refusal: quiet,
        ears: None,
    }
}

/// Start `options` and wait for its exit code.
fn exit_code(options: &SpawnOptions) -> Option<i32> {
    let (tx, rx) = mpsc::channel();
    let process = spawn(options, move |event| {
        if let Event::Exit(exit) = event {
            let _ = tx.send(exit.code);
        }
    })
    .expect("the program starts");
    let code = rx
        .recv_timeout(Duration::from_secs(20))
        .expect("the program ends");
    drop(process);
    code
}

#[cfg(target_os = "macos")]
#[test]
fn a_spawn_with_a_confinement_reads_and_writes_only_what_it_was_granted() {
    let granted = folder("granted");
    let (inside, out) = (granted.join("in"), granted.join("out"));
    std::fs::create_dir_all(&inside).unwrap();
    std::fs::create_dir_all(&out).unwrap();
    std::fs::write(inside.join("note.txt"), "inside").unwrap();
    let outside = folder("outside");
    std::fs::write(outside.join("secret.txt"), "outside").unwrap();
    let confine = confine(&inside.display().to_string(), &out.display().to_string());
    let size = desk_sys::proc::PtySize { cols: 80, rows: 24 };
    for pty in [None, Some(size)] {
        let run = |program: &str, path: PathBuf| {
            exit_code(&SpawnOptions {
                program: program.to_owned(),
                args: vec![path.display().to_string()],
                cwd: Some(granted.clone()),
                pty,
                confine: Some(confine.clone()),
                ..SpawnOptions::default()
            })
        };
        assert_eq!(run("/bin/cat", inside.join("note.txt")), Some(0), "{pty:?}");
        assert_ne!(
            run("/bin/cat", outside.join("secret.txt")),
            Some(0),
            "{pty:?}"
        );
        assert_eq!(
            run("/usr/bin/touch", out.join("made.txt")),
            Some(0),
            "{pty:?}"
        );
        assert_ne!(
            run("/usr/bin/touch", inside.join("made.txt")),
            Some(0),
            "{pty:?}"
        );
        assert_ne!(
            run("/usr/bin/touch", outside.join("made.txt")),
            Some(0),
            "{pty:?}"
        );
        assert!(!outside.join("made.txt").exists());
        // The same program without a confinement runs with the OS user's rights, as before.
        let free = SpawnOptions {
            program: "/bin/cat".to_owned(),
            args: vec![outside.join("secret.txt").display().to_string()],
            pty,
            ..SpawnOptions::default()
        };
        assert_eq!(exit_code(&free), Some(0), "{pty:?}");
    }
}

#[cfg(not(target_os = "macos"))]
#[test]
fn a_confinement_this_system_cannot_apply_is_unsupported_never_ignored() {
    let granted = folder("nowhere");
    let me = std::env::current_exe().unwrap().display().to_string();
    let listed = SpawnOptions {
        program: me,
        args: vec!["--list".to_owned()],
        ..SpawnOptions::default()
    };
    let confined = SpawnOptions {
        confine: Some(confine(
            &granted.display().to_string(),
            &granted.display().to_string(),
        )),
        ..listed.clone()
    };
    let refused = spawn(&confined, |_| {})
        .err()
        .expect("a confinement this system cannot apply is refused");
    assert_eq!(refused.code, desk_sys::ErrorCode::Unsupported);
    assert_eq!(exit_code(&listed), Some(0));
}

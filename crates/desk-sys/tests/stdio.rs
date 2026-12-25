//! desk-sys stdio relay (feature `stdio`, ADR 0731): a process whose stdout and stderr nobody reads
//! goes on printing without waiting, and one whose output is read still shows all of it.
//!
//! The child program is this test binary again: the `child` test acts only when `DESK_SYS_TEST_CHILD`
//! names a role.

use std::io::{Read, Write};
use std::process::{Child, Command, Stdio};
use std::time::{Duration, Instant};

const ROLE: &str = "DESK_SYS_TEST_CHILD";
/// Many times what a pipe holds (16 to 64 KiB).
const FLOOD: usize = 4 << 20;

/// The child program.
#[test]
fn stdio_child() {
    let Ok(role) = std::env::var(ROLE) else {
        return;
    };
    if role != "flood-bare" {
        assert_eq!(
            desk_sys::stdio::relay(),
            2,
            "stdout and stderr are pipes here"
        );
    }
    match role.as_str() {
        "flood" | "flood-bare" => {
            let line = [b'x'; 1023];
            for _ in 0..FLOOD / 1024 {
                let _ = std::io::stderr().write_all(&line);
                let _ = std::io::stderr().write_all(b"\n");
                let _ = std::io::stdout().write_all(&line);
                let _ = std::io::stdout().write_all(b"\n");
            }
            desk_sys::stdio::flush(Duration::from_millis(100));
        }
        "say" => {
            let _ = writeln!(std::io::stdout(), "said:out");
            let _ = writeln!(std::io::stderr(), "said:err");
            assert!(desk_sys::stdio::flush(Duration::from_secs(10)));
        }
        other => panic!("no role {other}"),
    }
    std::process::exit(0);
}

fn start(role: &str) -> Child {
    Command::new(std::env::current_exe().unwrap())
        .args(["stdio_child", "--nocapture", "--test-threads=1"])
        .env(ROLE, role)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .unwrap()
}

/// Whether `child` ends within `limit`, and how.
fn ends(child: &mut Child, limit: Duration) -> Option<bool> {
    let began = Instant::now();
    while began.elapsed() < limit {
        if let Some(status) = child.try_wait().unwrap() {
            return Some(status.success());
        }
        std::thread::sleep(Duration::from_millis(20));
    }
    None
}

/// What froze the desk on 2026-12-13: nothing reads the pipes, and a print waits forever.
#[cfg(unix)]
#[test]
fn without_the_relay_a_print_nobody_reads_waits() {
    let mut child = start("flood-bare");
    let ended = ends(&mut child, Duration::from_secs(3));
    let _ = child.kill();
    let _ = child.wait();
    assert_eq!(ended, None, "the child should still be waiting to print");
}

#[test]
fn a_print_nobody_reads_never_waits() {
    let mut child = start("flood");
    // Held, never read, as a launcher that has gone leaves them.
    let _out = child.stdout.take();
    let _err = child.stderr.take();
    let ended = ends(&mut child, Duration::from_secs(60));
    if ended.is_none() {
        let _ = child.kill();
    }
    assert_eq!(
        ended,
        Some(true),
        "the child printed {FLOOD} bytes and ended"
    );
}

#[test]
fn what_is_read_still_arrives() {
    let mut child = start("say");
    let mut out = String::new();
    let mut err = String::new();
    child
        .stdout
        .take()
        .unwrap()
        .read_to_string(&mut out)
        .unwrap();
    child
        .stderr
        .take()
        .unwrap()
        .read_to_string(&mut err)
        .unwrap();
    assert!(child.wait().unwrap().success(), "{out}\n{err}");
    assert!(out.contains("said:out"), "{out}");
    assert!(err.contains("said:err"), "{err}");
}

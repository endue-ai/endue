//! One watch over many folders (feature `fs`): each change says which folder it was under.

use std::collections::BTreeSet;
use std::fs;
use std::path::PathBuf;
use std::sync::mpsc;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use desk_sys::fs::watch_all;

fn folders(count: usize) -> Vec<PathBuf> {
    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap()
        .as_nanos();
    let parent =
        std::env::temp_dir().join(format!("desk-sys-watch-all-{}-{nanos}", std::process::id()));
    (0..count)
        .map(|n| {
            let dir = parent.join(format!("app-{n}"));
            fs::create_dir_all(dir.join("ui")).unwrap();
            dir
        })
        .collect()
}

/// The threads of this process, where the OS lists them by name.
#[cfg(target_os = "macos")]
fn threads() -> usize {
    let out = std::process::Command::new("ps")
        .args(["-M", "-p", &std::process::id().to_string()])
        .output()
        .unwrap();
    String::from_utf8_lossy(&out.stdout)
        .lines()
        .count()
        .saturating_sub(1)
}

#[test]
fn a_change_names_the_folder_it_is_under() {
    let dirs = folders(3);
    // macOS may still report a folder made just before the watch.
    std::thread::sleep(Duration::from_millis(500));
    let (sender, receiver) = mpsc::channel();
    let watch = watch_all(&dirs, move |index| {
        let _ = sender.send(index);
    })
    .unwrap();
    std::thread::sleep(Duration::from_millis(200));
    fs::write(dirs[1].join("ui/index.html"), "<p>hi</p>").unwrap();
    let first = receiver.recv_timeout(Duration::from_secs(10)).unwrap();
    let mut seen = BTreeSet::from([first]);
    fs::write(dirs[2].join("app.json"), "{}").unwrap();
    let deadline = Instant::now() + Duration::from_secs(10);
    while !seen.contains(&2) && Instant::now() < deadline {
        seen.extend(receiver.recv_timeout(Duration::from_millis(100)));
    }
    assert_eq!(seen, BTreeSet::from([1, 2]));
    // Dropped, it lets its callback go: what is left ends, and nothing in it names another folder.
    drop(watch);
    assert!(receiver.iter().all(|index| index != 0));
}

#[test]
fn a_missing_folder_is_not_found() {
    let mut dirs = folders(1);
    dirs.push(dirs[0].join("gone"));
    let err = watch_all(&dirs, |_| {}).err().unwrap();
    assert_eq!(err.kind(), std::io::ErrorKind::NotFound);
}

/// A watch each would be a thread each on macOS: eighty apps, eighty threads for the desk's life.
#[cfg(target_os = "macos")]
#[test]
fn many_folders_take_one_thread() {
    let dirs = folders(40);
    let before = threads();
    let _watch = watch_all(&dirs, |_| {}).unwrap();
    let more = threads().saturating_sub(before);
    // The other tests of this file may start a thread or two of their own meanwhile.
    assert!(more < 10, "{more} more threads");
}

//! fs.watch's events: each goes to the caller that watches alone, a file written over and over is
//! not an event per write, watches of one folder share the OS's watch of it, and they end with the
//! app that started them.

mod support;

use std::fs;
use std::path::{Path, PathBuf};
use std::sync::mpsc::Receiver;
use std::time::{Duration, Instant};

use desk_core::{Core, Delivery};
use serde_json::{Value, json};
use support::{app_manage, call, grant, home, install_hello_declaring, roots, set_enabled};

const HELLO: &str = "example.hello";
const OTHER: &str = "example.other";
const WAIT: Duration = Duration::from_secs(10);

fn scope() -> Value {
    json!({ "permission": "fs:read", "paths": ["~/Documents/**", "~/Documents"] })
}

/// A desk with example.hello installed, it and another caller granted `~/Documents`.
fn desk(tag: &str) -> (Core, PathBuf) {
    let home = home(tag);
    let core = Core::new(roots(&home));
    install_hello_declaring(&core, &home, json!([scope()]));
    grant(&core, HELLO, scope());
    grant(&core, OTHER, scope());
    grant(&core, "desk", app_manage());
    (core, home)
}

fn watch(core: &Core, caller: &str, recursive: bool) -> String {
    let params = json!({ "path": "~/Documents", "recursive": recursive, "scope": scope() });
    let started = call(core, caller, "fs.watch", params).unwrap();
    started["watchId"].as_str().unwrap().to_owned()
}

/// Each fs.changed up to the first for `last` on `watch_id`, as (watch id, path, recipients).
fn changes_until(
    events: &Receiver<Delivery>,
    watch_id: &str,
    last: &str,
) -> Vec<(String, String, Option<Vec<String>>)> {
    let mut seen = Vec::new();
    loop {
        let delivery = events.recv_timeout(WAIT).expect("the change is reported");
        let event = serde_json::to_value(&delivery.event).unwrap();
        if event["event"] != "fs.changed" {
            continue;
        }
        let text = |key: &str| event["data"][key].as_str().unwrap().to_owned();
        let (id, path) = (text("watchId"), text("path"));
        let end = id == watch_id && path == last;
        seen.push((id, path, delivery.to));
        if end {
            return seen;
        }
    }
}

fn write(home: &Path, name: &str) {
    fs::write(home.join("Documents").join(name), "changed").unwrap();
}

#[test]
fn a_change_goes_to_the_caller_that_watches_alone() {
    let (core, home) = desk("watch-to");
    let events = core.events().subscribe_addressed();
    let id = watch(&core, HELLO, false);
    write(&home, "a.md");
    let seen = changes_until(&events, &id, "~/Documents/a.md");
    let to = Some(vec![HELLO.to_owned()]);
    assert!(seen.iter().all(|change| change.2 == to), "{seen:?}");
}

#[test]
fn a_file_written_over_and_over_is_not_an_event_a_write() {
    let (core, home) = desk("watch-often");
    let events = core.events().subscribe_addressed();
    let id = watch(&core, HELLO, false);
    let started = Instant::now();
    for _ in 0..200 {
        write(&home, "log.md");
        std::thread::sleep(Duration::from_millis(1));
    }
    // Reported after log.md even in one batch: a batch is in the order of its paths.
    write(&home, "the-end.md");
    let seen = changes_until(&events, &id, "~/Documents/the-end.md");
    let of_log = seen.iter().filter(|seen| seen.1.ends_with("/log.md"));
    // A path is quiet for 50 ms before its change is reported.
    let most = started.elapsed().as_millis() / 50 + 1;
    let count = of_log.count();
    assert!(
        count as u128 <= most,
        "{count} events for 200 writes: {most} at most"
    );
    assert!(count > 0, "{seen:?}");
}

#[test]
fn watches_of_one_folder_share_the_oss_and_end_with_their_app() {
    let (core, home) = desk("watch-shared");
    let events = core.events().subscribe_addressed();
    let (first, second) = (watch(&core, HELLO, false), watch(&core, HELLO, false));
    let other = watch(&core, OTHER, false);
    assert_ne!(first, second, "a window's watch is its own");
    assert_eq!((core.watch_count(), core.os_watch_count()), (3, 1));
    watch(&core, HELLO, true);
    assert_eq!((core.watch_count(), core.os_watch_count()), (4, 2));

    write(&home, "a.md");
    let mut missing = vec![&first, &second, &other];
    while !missing.is_empty() {
        for (id, _, to) in changes_until(&events, missing[0], "~/Documents/a.md") {
            missing.retain(|watch| **watch != id);
            let caller = if id == other { OTHER } else { HELLO };
            assert_eq!(to, Some(vec![caller.to_owned()]));
        }
    }

    set_enabled(&core, HELLO, false);
    assert_eq!((core.watch_count(), core.os_watch_count()), (1, 1));
    while events.try_recv().is_ok() {}
    write(&home, "b.md");
    let seen = changes_until(&events, &other, "~/Documents/b.md");
    assert!(seen.iter().all(|change| change.0 == other), "{seen:?}");

    // A folder made again in its place: the OS may still watch the one that went.
    fs::rename(home.join("Documents"), home.join("Old")).unwrap();
    fs::create_dir(home.join("Documents")).unwrap();
    let again = watch(&core, OTHER, false);
    assert_eq!((core.watch_count(), core.os_watch_count()), (2, 2));
    write(&home, "c.md");
    changes_until(&events, &again, "~/Documents/c.md");
}

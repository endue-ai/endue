//! A start that cannot go on (#913): it ends before the core is made and before there is a panic
//! hook, so what it leaves is a crash report of its own kind, `start`, which the next start shows.

use std::fs;
use std::path::Path;

use desk_crash::Crashes;

#[test]
fn a_start_that_cannot_go_on_leaves_a_crash_report() {
    let data = std::env::temp_dir().join(format!("desk-boot-start-failed-{}", std::process::id()));
    let _ = fs::remove_dir_all(&data);
    let home = Path::new("/srv/mira");
    let why = "endue cannot find its own files beside /srv/mira/Apps/endue-desk";
    let path = desk_boot::crash::start_failed("0.1.0", &data, Some(home), why).unwrap();
    assert!(path.starts_with(data.join("crashes")), "{}", path.display());

    let crashes = Crashes::in_data(&data);
    assert_eq!(crashes.count(), 1);
    let report = crashes
        .take_unseen()
        .expect("the next start has it to show");
    assert_eq!(report["kind"], "start");
    assert_eq!(report["version"], "0.1.0");
    let message = report["message"].as_str().unwrap();
    assert!(message.contains("its own files"), "{message}");
    assert!(!message.contains("/srv/mira"), "{message}");
    let _ = fs::remove_dir_all(data);
}

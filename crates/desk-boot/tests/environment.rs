//! An environment variable whose value does not parse (#922): the desk's log says so.

use std::fs;
use std::process::Command;
use std::sync::Arc;
use std::time::Duration;

use desk_boot::report::reports;
use desk_bridge::{LogEntry, LogLevel};
use desk_core::{Core, Roots};

/// The environment is the process's, so it runs in one of its own.
#[test]
fn a_value_that_does_not_parse_is_one_line_in_the_log() {
    let variable = desk_env::DESK_SOCKET_ANSWERS;
    if std::env::var(variable.name()).as_deref() != Ok("yes") {
        let test = "a_value_that_does_not_parse_is_one_line_in_the_log";
        let child = Command::new(std::env::current_exe().unwrap())
            .args([test, "--exact"])
            .env(variable.name(), "yes")
            .output()
            .unwrap();
        assert!(child.status.success(), "{child:?}");
        return;
    }
    let data = std::env::temp_dir().join(format!("desk-environment-{}", std::process::id()));
    let _ = fs::remove_dir_all(&data);
    let logs = data.join("logs");
    let home = data.clone();
    let core = Core::new(Roots { home }).with_log_dir(logs.clone());
    let core = Arc::new(core);
    reports().connect(&core);
    for _ in 0..3 {
        assert_eq!(variable.get(), None);
    }
    assert!(reports().flush(Duration::from_secs(10)));
    let log = fs::read_to_string(logs.join("desk.log")).unwrap();
    let _ = fs::remove_dir_all(&data);

    let [line] = log.lines().collect::<Vec<_>>()[..] else {
        panic!("not one line: {log}");
    };
    let line: LogEntry = serde_json::from_str(line).unwrap();
    assert_eq!(
        (line.channel.as_str(), line.level),
        ("boot", LogLevel::Warn)
    );
    assert_eq!(
        line.message,
        "DESK_SOCKET_ANSWERS is \"yes\", not 0 or 1: its default stands (0)"
    );
    assert_eq!(line.fields.unwrap()["variable"], "DESK_SOCKET_ANSWERS");
}

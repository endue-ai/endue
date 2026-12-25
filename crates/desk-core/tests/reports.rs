//! What the shell and the boot report goes to the log in channels of the desk's own (#917, ADR
//! 0431), beside the core's and the apps'. What says it, and when, is desk-boot's
//! (`crates/desk-boot/tests/reports.rs`).

mod support;

use std::fs;
use std::time::{Duration, UNIX_EPOCH};

use desk_bridge::LogLevel;
use desk_core::Core;
use serde_json::{Map, Value, json};
use support::*;

const NOTES: &str = "example.notes";

fn fields(fields: Value) -> Map<String, Value> {
    fields.as_object().unwrap().clone()
}

#[test]
fn the_desks_own_channels_are_in_desk_log_beside_the_cores() {
    let home = home("reports");
    let logs = home.join("logs");
    let core = Core::new(roots(&home)).with_log_dir(logs.clone());
    let early = UNIX_EPOCH + Duration::from_millis(1_764_547_200_123);

    core.log(LogLevel::Info, "the core's", None);
    let secret = fields(json!({ "surface": "main.notes", "apiKey": "k3y" }));
    core.log_from("web-host", LogLevel::Warn, "not imported", secret, None);
    let params = json!({ "level": "info", "message": "an app's" });
    call(&core, NOTES, "log.write", params).unwrap();
    core.log_from(
        "boot",
        LogLevel::Error,
        "it waited",
        Map::new(),
        Some(early),
    );

    // As `desk log` has them.
    grant(&core, "desk", json!({ "permission": "log:read" }));
    let tail = |params: Value| {
        let tailed = call(&core, "desk", "log.tail", params).unwrap();
        tailed["entries"].as_array().unwrap().clone()
    };
    let scope = json!({ "permission": "log:read" });
    let all = tail(json!({ "scope": scope }));
    let seen: Vec<_> = all
        .iter()
        .map(|e| json!([e["channel"], e["level"], e["message"], e["fields"]]))
        .collect();
    assert_eq!(
        seen,
        [
            json!(["core", "info", "the core's", null]),
            json!(["web-host", "warn", "not imported",
                { "surface": "main.notes", "apiKey": "***" }]),
            json!([NOTES, "info", "an app's", null]),
            json!(["boot", "error", "it waited",
                { "saidAt": "2025-12-01T00:00:00.123Z" }]),
        ]
    );
    // It is stamped as it is written.
    assert!(all.is_sorted_by_key(|entry| entry["at"].as_str().unwrap().to_owned()));
    let boot = tail(json!({ "scope": scope, "channel": "boot" }));
    assert_eq!(boot, [all[3].clone()]);

    // And as the file has them.
    let text = fs::read_to_string(logs.join("desk.log")).unwrap();
    let lines: Vec<Value> = text
        .lines()
        .map(|line| serde_json::from_str(line).unwrap())
        .collect();
    assert_eq!(lines, all);
    let _ = fs::remove_dir_all(home);
}

/// A start that ends before there is a core keeps entries of its own.
#[test]
fn an_entry_made_without_a_core_is_as_the_log_would_have_it() {
    let at = UNIX_EPOCH + Duration::from_millis(1_764_547_200_123);
    let secret = fields(json!({ "answer": { "password": "hunter2", "status": 401 } }));
    let entry = Core::log_entry(at, "boot", LogLevel::Warn, "refused", Some(secret));
    assert_eq!(
        serde_json::to_value(entry).unwrap(),
        json!({
            "at": "2025-12-01T00:00:00.123Z",
            "channel": "boot",
            "level": "warn",
            "message": "refused",
            "fields": { "answer": { "password": "***", "status": 401 } },
        })
    );
}

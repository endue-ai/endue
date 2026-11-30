//! What this test process reported (#917, ADR 0431), as `desk log` has it. What reports is the whole
//! process's, so every test shares one log: each looks for what only it has said.

use std::sync::{Arc, LazyLock};
use std::time::Duration;

use desk_boot::report::reports;
use desk_bridge::{BridgeResponse, LogEntry, LogTailResult};
use desk_core::{Core, Roots};
use serde_json::{from_value, json};

/// The caller that reads the log.
const READER: &str = "desk";

/// A core with its log in memory, for as long as the process.
static CORE: LazyLock<Arc<Core>> = LazyLock::new(|| {
    let home = std::env::temp_dir().join("desk-shell-reported");
    let core = Arc::new(Core::new(Roots { home }));
    core.grant(
        READER,
        from_value(json!({ "permission": "log:read" })).unwrap(),
    );
    reports().connect(&core);
    core
});

/// Have the process report to the log from now on.
pub fn start() {
    LazyLock::force(&CORE);
}

/// What `channel` said with `text` in it since the process reports to the log.
pub fn lines(channel: &str, text: &str) -> Vec<LogEntry> {
    assert!(reports().flush(Duration::from_secs(10)), "it is written");
    let request = json!({ "id": 1, "method": "log.tail", "params": {
        "scope": { "permission": "log:read" }, "channel": channel, "count": 1_000,
    } });
    let answer = CORE.handle(READER, from_value(request).unwrap());
    let BridgeResponse::BridgeSuccess(answer) = answer else {
        panic!("{answer:?}");
    };
    let tail: LogTailResult = from_value(answer.result).unwrap();
    let said = tail.entries.into_iter();
    said.filter(|entry| entry.message.contains(text)).collect()
}

//! The `proc:spawn` grant an MCP server's caller holds to run its program.

use desk_core::Core;
use serde_json::{Value, json};

use crate::calls::call;
use crate::process::ServerConfig;

/// Ask the person to let `caller` run the server's program, for always.
pub(crate) fn ask(core: &Core, caller: &str, config: &ServerConfig) -> bool {
    let reason = format!(
        "Start the MCP server {}: {}. Its tools become commands that agents may ask to run.",
        config.name,
        config.describe()
    );
    let params = json!({ "permission": spawn_scope(&config.command), "reason": reason,
        "duration": "always" });
    call(core, caller, "perm.request", params).is_ok_and(|answer| answer["granted"] == true)
}

/// Give back `caller`'s grants to run `command`, so the person is asked again.
pub(crate) fn forget(core: &Core, caller: &str, command: &str) {
    let params = json!({ "permission": spawn_scope(command) });
    let Ok(answer) = call(core, caller, "perm.query", params) else {
        return;
    };
    for grant in answer["grants"].as_array().into_iter().flatten() {
        if let Some(id) = grant["grantId"].as_str() {
            let _ = call(core, caller, "perm.revoke", json!({ "grantId": id }));
        }
    }
}

/// Whether a grant of `caller` still covers running `command`.
pub(crate) fn held(core: &Core, caller: &str, command: &str) -> bool {
    let params = json!({ "permission": spawn_scope(command) });
    let answer = call(core, caller, "perm.query", params);
    answer.is_ok_and(|a| {
        a["grants"]
            .as_array()
            .is_some_and(|grants| !grants.is_empty())
    })
}

fn spawn_scope(command: &str) -> Value {
    json!({ "permission": "proc:spawn", "commands": [command] })
}

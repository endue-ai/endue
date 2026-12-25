//! The grant an MCP server's caller holds: `proc:spawn` to run its program, or `net:fetch` of the
//! host and port of a local web service (ADR 0562).

use desk_core::{Core, mcp_loopback};
use serde_json::{Value, json};

use crate::calls::call;
use crate::process::ServerConfig;

/// Ask the person to let `caller` run the server's program, for always.
pub(crate) fn ask(core: &Core, caller: &str, config: &ServerConfig) -> bool {
    let verb = if config.url.is_some() {
        "Connect to"
    } else {
        "Start"
    };
    let reason = format!(
        "{verb} the MCP server {}: {}. Its tools become commands that agents may ask to run.",
        config.name,
        config.describe()
    );
    let params = json!({ "permission": scope(config), "reason": reason,
        "duration": "always" });
    call(core, caller, "perm.request", params).is_ok_and(|answer| answer["granted"] == true)
}

/// Give back `caller`'s grants for the server, so the person is asked again.
pub(crate) fn forget(core: &Core, caller: &str, config: &ServerConfig) {
    let params = json!({ "permission": scope(config) });
    let Ok(answer) = call(core, caller, "perm.query", params) else {
        return;
    };
    for grant in answer["grants"].as_array().into_iter().flatten() {
        if let Some(id) = grant["grantId"].as_str() {
            let _ = call(core, caller, "perm.revoke", json!({ "grantId": id }));
        }
    }
}

/// Whether a grant of `caller` still covers the server.
pub(crate) fn held(core: &Core, caller: &str, config: &ServerConfig) -> bool {
    let params = json!({ "permission": scope(config) });
    let answer = call(core, caller, "perm.query", params);
    answer.is_ok_and(|a| {
        a["grants"]
            .as_array()
            .is_some_and(|grants| !grants.is_empty())
    })
}

/// `net:fetch` of a local web service's host and port, else `proc:spawn` of its program.
fn scope(config: &ServerConfig) -> Value {
    match config.url.as_deref().and_then(mcp_loopback) {
        Some(local) => json!({ "permission": "net:fetch", "hosts": [local.host] }),
        None => json!({ "permission": "proc:spawn", "commands": [config.command] }),
    }
}

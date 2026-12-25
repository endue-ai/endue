//! Bridge calls an MCP server's thread makes as its caller, and its log channel.

use std::sync::Arc;

use desk_bridge::{BridgeError, BridgeRequest, BridgeResponse};
use desk_core::Core;
use serde_json::{Value, json};

/// `log.write` on the server's own channel.
#[derive(Clone)]
pub(crate) struct Logger {
    core: Arc<Core>,
    caller: String,
}

impl Logger {
    pub(crate) fn new(core: &Arc<Core>, caller: &str) -> Self {
        let (core, caller) = (Arc::clone(core), caller.to_owned());
        Self { core, caller }
    }

    pub(crate) fn write(&self, level: &str, message: String) {
        let params = json!({ "level": level, "message": message });
        let _ = call(&self.core, &self.caller, "log.write", params);
    }
}

/// One bridge call as `caller`.
pub(crate) fn call(
    core: &Core,
    caller: &str,
    method: &str,
    params: Value,
) -> Result<Value, BridgeError> {
    let request = json!({ "id": 0, "method": method, "params": params });
    let request: BridgeRequest = serde_json::from_value(request).map_err(|why| BridgeError {
        code: desk_bridge::ErrorCode::InvalidParams,
        message: why.to_string(),
        permission: None,
    })?;
    match core.handle(caller, request) {
        BridgeResponse::BridgeSuccess(ok) => Ok(ok.result),
        BridgeResponse::BridgeFailure(failed) => Err(failed.error),
    }
}

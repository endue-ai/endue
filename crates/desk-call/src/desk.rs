//! What the calls ask of the desk.

use std::sync::Arc;

use desk_bridge::{CallChangedData, CallSaidData, LogLevel};
use desk_core::Core;
use serde_json::{Map, json};

/// The desk as the calls see it.
pub trait Desk: Send + Sync {
    /// How a call goes on.
    fn changed(&self, data: CallChangedData);
    /// A line of hers in a call ended.
    fn said(&self, data: CallSaidData);
    /// One entry of the permission log: that a call was made or refused, never its number.
    fn log(&self, allowed: bool, what: &str);
}

/// The [`Desk`] over a [`Core`]: what happens goes to the runtime, and each call is an entry of
/// `perm`, without the number called or a word of what was said.
pub struct CoreDesk {
    core: Arc<Core>,
}

impl CoreDesk {
    pub fn new(core: Arc<Core>) -> Self {
        Self { core }
    }
}

impl Desk for CoreDesk {
    fn changed(&self, data: CallChangedData) {
        self.core.call_changed(data);
    }

    fn said(&self, data: CallSaidData) {
        self.core.call_said(data);
    }

    fn log(&self, allowed: bool, what: &str) {
        let decision = if allowed { "allowed" } else { "refused" };
        let mut fields = Map::new();
        fields.insert("caller".to_owned(), json!("desk"));
        fields.insert("permission".to_owned(), json!("call"));
        fields.insert("decision".to_owned(), json!(decision));
        fields.insert("target".to_owned(), json!(what));
        let level = if allowed {
            LogLevel::Info
        } else {
            LogLevel::Warn
        };
        let message = format!("desk {decision} call {what}");
        self.core.log_from("perm", level, message, fields, None);
    }
}

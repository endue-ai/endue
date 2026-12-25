//! The [`Desk`] over a [`Core`]: lines and changes go to the runtime, and every line and refusal is
//! an entry of `perm` as `messenger:telegram`, without its words.

use std::sync::Arc;

use desk_bridge::{LogLevel, MessengerLineData};
use desk_core::Core;
use serde_json::{Map, json};

use crate::desk::{Desk, Logged};

/// Who a line is logged as.
const CALLER: &str = "messenger:telegram";

pub struct CoreDesk {
    core: Arc<Core>,
}

impl CoreDesk {
    pub fn new(core: Arc<Core>) -> Self {
        Self { core }
    }
}

impl Desk for CoreDesk {
    fn line(&self, line: MessengerLineData) {
        self.core.messenger_line(line);
    }

    fn changed(&self, paired: bool) {
        self.core.messenger_changed(paired);
    }

    fn log(&self, entry: Logged) {
        let decision = if entry.allowed { "allowed" } else { "refused" };
        let mut message = format!("{CALLER} {decision} messenger {}", entry.target);
        let mut fields = Map::new();
        fields.insert("caller".to_owned(), json!(CALLER));
        fields.insert("permission".to_owned(), json!("messenger"));
        fields.insert("decision".to_owned(), json!(decision));
        fields.insert("target".to_owned(), json!(entry.target));
        if let Some(reason) = entry.reason {
            message.push_str(&format!(" ({reason})"));
            fields.insert("reason".to_owned(), json!(reason));
        }
        let level = if entry.allowed {
            LogLevel::Info
        } else {
            LogLevel::Warn
        };
        self.core.log_from("perm", level, message, fields, None);
    }
}

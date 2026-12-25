//! The [`Desk`] over a [`Core`]: messages and changes go to the runtime, and every message read or
//! refused is an entry of `perm` as `friend:<handle>`, without its words.

use std::sync::Arc;

use desk_bridge::{Friend, FriendMessage, FriendsAnsweredData, LogLevel};
use desk_core::Core;
use serde_json::{Map, json};

use crate::desk::{Desk, Logged};

pub struct CoreDesk {
    core: Arc<Core>,
}

impl CoreDesk {
    pub fn new(core: Arc<Core>) -> Self {
        Self { core }
    }
}

impl Desk for CoreDesk {
    fn changed(&self, known: Option<String>) {
        self.core.friends_changed(known);
    }

    fn message(&self, task: String, from: Friend, message: FriendMessage) {
        self.core.friends_message(task, from, message);
    }

    fn answered(&self, answered: FriendsAnsweredData) {
        self.core.friends_answered(answered);
    }

    fn log(&self, entry: Logged) {
        let caller = format!("friend:{}", entry.who);
        let decision = if entry.allowed { "allowed" } else { "refused" };
        let mut message = format!("{caller} {decision} friends {}", entry.target);
        let mut fields = Map::new();
        fields.insert("caller".to_owned(), json!(caller));
        fields.insert("permission".to_owned(), json!("friends"));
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

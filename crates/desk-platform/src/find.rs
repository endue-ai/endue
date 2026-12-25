//! Words found in one conversation, its pinned messages (ADR 0750) and a rewind (ADR 0751), as
//! endue.ai's find bar, pins and Rewind from here use them: every match of 2 to 64 characters in
//! reading order (200 at most, `truncated` past that), each with its message, a snippet and where
//! the words fall in it; a message pinned or unpinned; the conversation's pins, the first pinned
//! first; and the conversation rewound from a message, which goes with every one after it.

use desk_sys::net::Method;
use serde::Deserialize;
use serde_json::json;

use crate::http::{encode, with_query};
use crate::wire::nullable;
use crate::{ErrorKind, Platform, PlatformError, Result};

/// The words a search takes, in characters, as endue AI counts them.
pub const FIND_MIN: usize = 2;
pub const FIND_MAX: usize = 64;

/// One match: its message, a snippet, and where the words fall in it (character offsets).
#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
pub struct FoundMessage {
    #[serde(default)]
    pub message_id: Option<String>,
    #[serde(default, deserialize_with = "nullable")]
    pub snippet: String,
    #[serde(default, deserialize_with = "nullable")]
    pub highlights: Vec<(u32, u32)>,
}

/// Every match in a conversation, in reading order, and whether endue AI cut the list.
#[derive(Debug, Clone, Default, PartialEq, Eq, Deserialize)]
pub struct Found {
    #[serde(default, deserialize_with = "nullable")]
    pub items: Vec<FoundMessage>,
    #[serde(default)]
    pub truncated: bool,
}

/// One pinned message.
#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
pub struct PinnedMessage {
    pub message_id: String,
    pub role: String,
    #[serde(default, deserialize_with = "nullable")]
    pub content: String,
    #[serde(default, deserialize_with = "nullable")]
    pub created_at: String,
    #[serde(default, deserialize_with = "nullable")]
    pub pinned_at: String,
    #[serde(default)]
    pub removed: bool,
}

#[derive(Deserialize)]
struct Pins {
    #[serde(default, deserialize_with = "nullable")]
    items: Vec<PinnedMessage>,
}

#[derive(Deserialize)]
struct Rewound {
    #[serde(default)]
    rewound_count: u32,
}

#[derive(Deserialize)]
struct PinAnswer {
    #[serde(default)]
    pinned_at: Option<String>,
}

fn conversation(id: &str) -> String {
    format!("/api/v1/ai/conversations/{}", encode(id))
}

impl Platform {
    /// Every match of `words` in conversation `id`, in reading order.
    pub fn find_in_conversation(&self, id: &str, words: &str) -> Result<Found> {
        let words = words.trim();
        let n = words.chars().count();
        if !(FIND_MIN..=FIND_MAX).contains(&n) {
            let why = format!("Find takes {FIND_MIN} to {FIND_MAX} characters");
            return Err(PlatformError::new(ErrorKind::Invalid, why));
        }
        let query = [
            ("q", Some(words.to_owned())),
            ("conversation_id", Some(id.to_owned())),
            ("collapse", Some("false".to_owned())),
        ];
        let path = with_query("/api/v1/ai/conversations/search", &query);
        self.read(Method::Get, &path, None, "the matches")
    }

    /// Pin or unpin message `message` of conversation `id`; when it is pinned, none once it is not.
    pub fn pin_message(&self, id: &str, message: &str, pinned: bool) -> Result<Option<String>> {
        let path = format!("{}/messages/{}/pin", conversation(id), encode(message));
        let answer: PinAnswer = if pinned {
            self.read(Method::Put, &path, Some(&json!({})), "the pin")?
        } else {
            self.read(Method::Delete, &path, None, "the pin")?
        };
        Ok(answer.pinned_at.filter(|at| !at.is_empty()))
    }

    /// Conversation `id`'s pinned messages, the first pinned first.
    pub fn conversation_pins(&self, id: &str) -> Result<Vec<PinnedMessage>> {
        let path = format!("{}/pins", conversation(id));
        let pins: Pins = self.read(Method::Get, &path, None, "the pins")?;
        Ok(pins.items)
    }

    /// Rewind conversation `id` from message `message`, that message included; how many went.
    pub fn rewind(&self, id: &str, message: &str) -> Result<u32> {
        let path = format!("{}/rewind", conversation(id));
        let body = json!({ "message_id": message });
        let rewound: Rewound = self.read(Method::Post, &path, Some(&body), "the rewind")?;
        Ok(rewound.rewound_count)
    }
}

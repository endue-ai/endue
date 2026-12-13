//! The fake's find, pins (ADR 0750) and rewind (ADR 0751): a search in one conversation over its
//! kept rows, every match of the person's and the agent's words in reading order with the words
//! marked; a row pinned or unpinned; the conversation's pins, the first pinned first; and a rewind,
//! which drops a row and every one after it.

use serde_json::{Value, json};

use super::Seen;
use super::routes::{Answer, error, ok};
use super::state::State;

/// The answer to `seen`, when it is a search in a conversation or one of its pin routes.
pub(super) fn answer(state: &mut State, seen: &Seen, parts: &[&str]) -> Option<Answer> {
    let envelope = |data: Value| ok(json!({ "success": true, "data": data }));
    match (seen.method.as_str(), parts) {
        ("GET", ["api", "v1", "ai", "conversations", "search"]) => {
            let q = seen
                .query
                .get("q")
                .map(|q| q.trim().to_lowercase())
                .unwrap_or_default();
            let n = q.chars().count();
            if !(2..=64).contains(&n) {
                return Some(error(400, "VALIDATION_ERROR", "q must be 2-64 characters"));
            }
            let id = seen
                .query
                .get("conversation_id")
                .cloned()
                .unwrap_or_default();
            let items: Vec<Value> = state
                .messages
                .get(&id)
                .into_iter()
                .flatten()
                .filter(|r| r["role"] == "user" || r["role"] == "assistant")
                .filter_map(|r| {
                    let text = r["content"].as_str()?;
                    let at = text.to_lowercase().find(&q)?;
                    let start = text[..at].chars().count();
                    Some(json!({
                        "conversation_id": id, "message_id": r["id"], "snippet": text,
                        "highlights": [[start, start + n]], "matched_in": "content"
                    }))
                })
                .collect();
            Some(envelope(json!({ "items": items, "truncated": false })))
        }
        (
            "PUT" | "DELETE",
            [
                "api",
                "v1",
                "ai",
                "conversations",
                id,
                "messages",
                message,
                "pin",
            ],
        ) => {
            let at = state.tick();
            let row = state
                .messages
                .get_mut(*id)
                .and_then(|rows| rows.iter_mut().find(|r| r["id"] == *message))
                .filter(|r| r["role"] == "user" || r["role"] == "assistant");
            let Some(row) = row else {
                return Some(error(404, "NOT_FOUND", "Message not found"));
            };
            if seen.method == "PUT" {
                if row.get("pinned_at").is_none_or(Value::is_null) {
                    row["pinned_at"] = json!(at);
                }
            } else {
                row["pinned_at"] = Value::Null;
            }
            let pinned = row["pinned_at"].clone();
            Some(envelope(
                json!({ "message_id": message, "pinned_at": pinned }),
            ))
        }
        ("GET", ["api", "v1", "ai", "conversations", id, "pins"]) => {
            let mut items: Vec<Value> = state
                .messages
                .get(*id)
                .into_iter()
                .flatten()
                .filter(|r| r["pinned_at"].is_string())
                .map(|r| {
                    let words: String = r["content"]
                        .as_str()
                        .unwrap_or_default()
                        .chars()
                        .take(600)
                        .collect();
                    json!({
                        "message_id": r["id"], "conversation_id": id, "thread_title": null,
                        "role": r["role"], "content": words, "created_at": r["created_at"],
                        "pinned_at": r["pinned_at"], "removed": false
                    })
                })
                .collect();
            items.sort_by(|a, b| a["pinned_at"].as_str().cmp(&b["pinned_at"].as_str()));
            Some(envelope(json!({ "items": items })))
        }
        ("POST", ["api", "v1", "ai", "conversations", id, "rewind"]) => {
            let message = seen.body["message_id"]
                .as_str()
                .unwrap_or_default()
                .to_owned();
            if !message.starts_with("msg_") {
                return Some(error(400, "BAD_REQUEST", "message_id must be a msg_ id"));
            }
            let rows = state.messages.get_mut(*id)?;
            let Some(at) = rows.iter().position(|r| r["id"] == message.as_str()) else {
                return Some(error(404, "NOT_FOUND", "message not found"));
            };
            let gone = rows.split_off(at).len();
            Some(envelope(
                json!({ "rewound_count": gone, "from_message_id": message }),
            ))
        }
        _ => None,
    }
}

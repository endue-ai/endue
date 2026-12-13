//! An agent's memories as the window's Studio inspector reads and changes them (ADR 0743), as
//! endue.ai's Memory panel does: a page with each memory's words, narrowed by kind or a search; one
//! added by hand for the agent; its words, pin or archive changed; one deleted; a promise moved on.
//! A memory's history and Dream's summaries are not read.

use desk_sys::net::Method;
use serde::Deserialize;
use serde_json::{Map, Value, json};

use crate::http::{encode, with_query};
use crate::{ErrorKind, Platform, PlatformError, Result};

/// The most memories one page holds: endue AI answers 100 at most.
pub const MAX_MEMORIES: u32 = 100;
/// The longest words a memory added or changed here has.
pub const MAX_MEMORY_TEXT: usize = 4000;
/// The longest key of a fact or a rule.
pub const MAX_MEMORY_KEY: usize = 200;

const CATEGORIES: [&str; 4] = ["episodic", "semantic", "procedural", "prospective"];
const STATUSES: [&str; 5] = ["open", "waiting", "done", "cancelled", "failed"];

/// One memory as the inspector shows it.
#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
pub struct MemoryRow {
    pub id: String,
    pub category: String,
    #[serde(default)]
    pub archived_at: Option<String>,
    #[serde(default)]
    pub scope: Option<String>,
    #[serde(default)]
    pub key: Option<String>,
    #[serde(default)]
    pub value: Option<Value>,
    #[serde(default)]
    pub status: Option<String>,
    #[serde(default)]
    pub pinned: bool,
    #[serde(default)]
    pub source: Option<String>,
    #[serde(default)]
    pub created_at: Option<String>,
    #[serde(default)]
    pub updated_at: Option<String>,
}

impl MemoryRow {
    /// Its words: `value.text`, or nothing when endue AI keeps none.
    pub fn text(&self) -> String {
        self.value
            .as_ref()
            .and_then(|v| v.get("text"))
            .and_then(Value::as_str)
            .unwrap_or_default()
            .to_owned()
    }
}

#[derive(Deserialize)]
struct Rows {
    #[serde(default)]
    items: Vec<MemoryRow>,
    #[serde(default)]
    total: Option<u64>,
}

/// Which page of memories to read: of one kind, or matching a search.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct MemoryQuery {
    pub category: Option<String>,
    pub q: Option<String>,
    pub page: u32,
    pub limit: u32,
}

/// One change to a memory.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum MemoryChange {
    Text(String),
    Pinned(bool),
    Archived(bool),
}

fn invalid(message: &str) -> PlatformError {
    PlatformError::new(ErrorKind::Invalid, message)
}

/// The words of a memory, trimmed: 1 to 4000 characters.
fn words(text: &str) -> Result<String> {
    let text = text.trim();
    if text.is_empty() || text.chars().count() > MAX_MEMORY_TEXT {
        return Err(invalid("A memory's words have 1 to 4000 characters"));
    }
    Ok(text.to_owned())
}

fn memories_path(agent_id: &str) -> String {
    format!("/api/v1/ai/agents/{}/memories", encode(agent_id))
}

fn memory_path(agent_id: &str, memory_id: &str) -> String {
    format!("{}/{}", memories_path(agent_id), encode(memory_id))
}

impl Platform {
    /// One page of the agent's memories, the newest first, and how many match in all.
    pub fn agent_memories(
        &self,
        agent_id: &str,
        query: &MemoryQuery,
    ) -> Result<(Vec<MemoryRow>, u64)> {
        if let Some(category) = &query.category
            && !CATEGORIES.contains(&category.as_str())
        {
            return Err(invalid("Choose a memory's kind"));
        }
        let path = with_query(
            &memories_path(agent_id),
            &[
                ("category", query.category.clone()),
                ("q", query.q.clone().filter(|q| !q.trim().is_empty())),
                ("page", Some(query.page.max(1).to_string())),
                (
                    "limit",
                    Some(query.limit.clamp(1, MAX_MEMORIES).to_string()),
                ),
            ],
        );
        let rows: Rows = self.read(Method::Get, &path, None, "the memories")?;
        let total = rows
            .total
            .unwrap_or_else(|| u64::try_from(rows.items.len()).unwrap_or(u64::MAX));
        Ok((rows.items, total))
    }

    /// Add a memory for the agent by hand (scope agent); a fact or a rule needs its key.
    pub fn create_memory(
        &self,
        agent_id: &str,
        category: &str,
        key: Option<&str>,
        text: &str,
        pinned: bool,
    ) -> Result<MemoryRow> {
        if !CATEGORIES.contains(&category) {
            return Err(invalid("Choose a memory's kind"));
        }
        let text = words(text)?;
        let mut body = Map::new();
        body.insert("scope".into(), json!("agent"));
        body.insert("category".into(), json!(category));
        if matches!(category, "semantic" | "procedural") {
            let key = key.map(str::trim).unwrap_or_default();
            if key.is_empty() || key.chars().count() > MAX_MEMORY_KEY {
                return Err(invalid("A fact or a rule has a key of 1 to 200 characters"));
            }
            body.insert("key".into(), json!(key));
        }
        body.insert("value".into(), json!({ "text": text }));
        if pinned {
            body.insert("pinned".into(), json!(true));
        }
        self.read(
            Method::Post,
            &memories_path(agent_id),
            Some(&Value::Object(body)),
            "the new memory",
        )
    }

    /// Change a memory's words, pin it, or put it away or bring it back.
    pub fn update_memory(
        &self,
        agent_id: &str,
        memory_id: &str,
        change: &MemoryChange,
    ) -> Result<MemoryRow> {
        let body = match change {
            MemoryChange::Text(text) => json!({ "value": { "text": words(text)? } }),
            MemoryChange::Pinned(pinned) => json!({ "pinned": pinned }),
            MemoryChange::Archived(archived) => json!({ "archived": archived }),
        };
        self.read(
            Method::Patch,
            &memory_path(agent_id, memory_id),
            Some(&body),
            "the memory",
        )
    }

    /// Delete a memory and its history.
    pub fn delete_memory(&self, agent_id: &str, memory_id: &str) -> Result<()> {
        self.send(Method::Delete, &memory_path(agent_id, memory_id), None)
    }

    /// Move a promise on; one that ended moves no more.
    pub fn transition_memory(
        &self,
        agent_id: &str,
        memory_id: &str,
        status: &str,
    ) -> Result<MemoryRow> {
        if !STATUSES.contains(&status) {
            return Err(invalid("Choose where the promise stands"));
        }
        self.read(
            Method::Post,
            &format!("{}/transitions", memory_path(agent_id, memory_id)),
            Some(&json!({ "status": status })),
            "the promise",
        )
    }
}

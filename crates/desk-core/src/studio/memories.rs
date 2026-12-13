//! An agent's memory in its window's Studio inspector (ADR 0743), as endue.ai's Memory panel reads
//! and changes it: a page with each memory's words (`studio.memories.list`), one added by hand for
//! the agent (`.create`), its words, pin or archive changed (`.update`), one deleted (`.remove`),
//! and a promise moved on (`.transition`). Only the shell reads a memory's words or changes one.

use desk_bridge::{
    StudioCommitmentStatus, StudioMemoriesCreateParams, StudioMemoriesCreateResult,
    StudioMemoriesListParams, StudioMemoriesListResult, StudioMemoriesRemoveResult,
    StudioMemoriesTransitionParams, StudioMemoriesTransitionResult, StudioMemoriesUpdateParams,
    StudioMemoriesUpdateResult, StudioMemoryCategory, StudioMemoryItem, StudioMemoryParams,
    StudioMemoryScope, StudioMemorySource,
};
use desk_platform::{MAX_MEMORIES, MemoryChange, MemoryQuery, MemoryRow};
use serde_json::json;

use super::spaces::id_of;
use super::thread::shell_only;
use crate::core_studio::{failed, invalid};
use crate::handler::{Answer, Core, json};

/// A memory's page is 50 unless the caller asks.
const PAGE: u32 = 50;

const fn category_name(category: StudioMemoryCategory) -> &'static str {
    match category {
        StudioMemoryCategory::Semantic => "semantic",
        StudioMemoryCategory::Procedural => "procedural",
        StudioMemoryCategory::Prospective => "prospective",
        StudioMemoryCategory::Episodic => "episodic",
    }
}

const fn status_name(status: StudioCommitmentStatus) -> &'static str {
    match status {
        StudioCommitmentStatus::Open => "open",
        StudioCommitmentStatus::Waiting => "waiting",
        StudioCommitmentStatus::Done => "done",
        StudioCommitmentStatus::Cancelled => "cancelled",
        StudioCommitmentStatus::Failed => "failed",
    }
}

/// A wire name read as one of the bridge's words; none for a word the bridge does not know.
fn word<T: serde::de::DeserializeOwned>(name: Option<&str>) -> Option<T> {
    serde_json::from_value(json!(name?)).ok()
}

/// A memory as the inspector shows it; none of a kind the bridge does not know.
pub(crate) fn memory_item(row: MemoryRow) -> Option<StudioMemoryItem> {
    let text = row.text();
    Some(StudioMemoryItem {
        category: word(Some(&row.category))?,
        scope: word(row.scope.as_deref()).unwrap_or(StudioMemoryScope::Agent),
        status: word(row.status.as_deref()),
        source: word::<StudioMemorySource>(row.source.as_deref()),
        key: row.key.filter(|k| !k.is_empty()),
        pinned: row.pinned,
        archived: row.archived_at.is_some(),
        created_at: row.created_at,
        updated_at: row.updated_at,
        text,
        id: row.id,
    })
}

fn ids(agent: &str, memory: &str) -> Result<(String, String), desk_bridge::BridgeError> {
    let agent = id_of(agent).ok_or_else(|| invalid("Choose an agent ID."))?;
    let memory = id_of(memory).ok_or_else(|| invalid("Choose a memory ID."))?;
    Ok((agent, memory))
}

fn shown(row: MemoryRow) -> Result<StudioMemoryItem, desk_bridge::BridgeError> {
    memory_item(row).ok_or_else(|| invalid("endue AI returned a memory the desk cannot show."))
}

impl Core {
    pub(crate) fn studio_memories_list(
        &self,
        caller: &str,
        params: StudioMemoriesListParams,
    ) -> Answer {
        shell_only(caller)?;
        let agent = id_of(&params.agent_id).ok_or_else(|| invalid("Choose an agent ID."))?;
        let page = u32::try_from(params.page.unwrap_or(1).max(1)).unwrap_or(u32::MAX);
        let limit = params
            .limit
            .map_or(PAGE, |l| u32::try_from(l).unwrap_or(MAX_MEMORIES))
            .clamp(1, MAX_MEMORIES);
        let platform = self.platform_for(caller, params.scope)?;
        let query = MemoryQuery {
            category: None,
            q: params.query.filter(|q| !q.trim().is_empty()),
            page,
            limit,
        };
        let (rows, total) = platform.agent_memories(&agent, &query).map_err(failed)?;
        let read = u64::from(page.saturating_sub(1)) * u64::from(limit)
            + u64::try_from(rows.len()).unwrap_or(u64::MAX);
        json(StudioMemoriesListResult {
            memories: rows.into_iter().filter_map(memory_item).collect(),
            has_more: read < total,
            total,
        })
    }

    pub(crate) fn studio_memories_create(
        &self,
        caller: &str,
        params: StudioMemoriesCreateParams,
    ) -> Answer {
        shell_only(caller)?;
        let agent = id_of(&params.agent_id).ok_or_else(|| invalid("Choose an agent ID."))?;
        let platform = self.platform_for(caller, params.scope)?;
        let made = platform
            .create_memory(
                &agent,
                category_name(params.category),
                params.key.as_deref(),
                &params.text,
                params.pinned.unwrap_or(false),
            )
            .map_err(failed)?;
        json(StudioMemoriesCreateResult {
            memory: shown(made)?,
        })
    }

    pub(crate) fn studio_memories_update(
        &self,
        caller: &str,
        params: StudioMemoriesUpdateParams,
    ) -> Answer {
        shell_only(caller)?;
        let (agent, memory) = ids(&params.agent_id, &params.memory_id)?;
        let change = match (params.text, params.pinned, params.archived) {
            (Some(text), None, None) => MemoryChange::Text(text),
            (None, Some(pinned), None) => MemoryChange::Pinned(pinned),
            (None, None, Some(archived)) => MemoryChange::Archived(archived),
            _ => {
                return Err(invalid(
                    "Change one thing at a time: text, pinned or archived.",
                ));
            }
        };
        let platform = self.platform_for(caller, params.scope)?;
        let row = platform
            .update_memory(&agent, &memory, &change)
            .map_err(failed)?;
        json(StudioMemoriesUpdateResult {
            memory: shown(row)?,
        })
    }

    pub(crate) fn studio_memories_remove(
        &self,
        caller: &str,
        params: StudioMemoryParams,
    ) -> Answer {
        shell_only(caller)?;
        let (agent, memory) = ids(&params.agent_id, &params.memory_id)?;
        let platform = self.platform_for(caller, params.scope)?;
        platform.delete_memory(&agent, &memory).map_err(failed)?;
        json(StudioMemoriesRemoveResult { removed: true })
    }

    pub(crate) fn studio_memories_transition(
        &self,
        caller: &str,
        params: StudioMemoriesTransitionParams,
    ) -> Answer {
        shell_only(caller)?;
        let (agent, memory) = ids(&params.agent_id, &params.memory_id)?;
        let platform = self.platform_for(caller, params.scope)?;
        let row = platform
            .transition_memory(&agent, &memory, status_name(params.status))
            .map_err(failed)?;
        json(StudioMemoriesTransitionResult {
            memory: shown(row)?,
        })
    }
}

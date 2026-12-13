//! Recall (ADR 0619): what bears on a line, for the context of a turn. First the entries that share
//! its words, as `search` finds them, then those that name what it names in other words, in Korean
//! or English (`concepts.rs`). memory.search on the bridge stays a search of words.

use desk_bridge::{MemoryHit, MemoryKind};

use crate::{Memory, MemoryError, concepts, entry, id, kind_name};

impl Memory {
    /// Entries that bear on `line`, best first: word matches, then matches by meaning.
    pub fn recall(
        &self,
        line: &str,
        kind: Option<MemoryKind>,
        limit: usize,
    ) -> Result<Vec<MemoryHit>, MemoryError> {
        let limit = limit.max(1);
        let mut hits = self.search(line, kind, limit)?;
        let Some(matching) = concepts::expression(line) else {
            return Ok(hits);
        };
        if hits.len() >= limit {
            return Ok(hits);
        }
        let state = self.fresh()?;
        let found = state
            .index
            .search_matching(&matching, kind_name(kind), limit + hits.len())?;
        for (found, snippet) in found {
            if hits.len() >= limit {
                break;
            }
            if hits.iter().any(|hit| id(&hit.entry) == found) {
                continue;
            }
            if let Some(entry) = entry(&state, &found) {
                hits.push(MemoryHit { entry, snippet });
            }
        }
        Ok(hits)
    }
}

//! Recall (ADR 0619, ADR 0994): what bears on a line, for the context of a turn. By words: first the
//! entries that share the line's, as `search` finds them, then those that name what it names in other
//! words, in Korean or English (`concepts.rs`). With a model in memory also by meaning (`meaning.rs`).
//! memory.search on the bridge stays a search of words.

use desk_bridge::{MemoryHit, MemoryKind};

use crate::{Memory, MemoryError, concepts, entry, id, kind_name};

/// The hits by words that stay first whatever the model makes of the line: a name, a number or a word
/// of the person's own says more by its letters.
const BY_WORDS: usize = 2;
/// How close in meaning to a line an entry is at least. Below it hardly any fact was one that was
/// meant, and a line that asks for none of them carries fewer (ADR 0994 has the numbers).
const LEAST: f32 = 0.15;

impl Memory {
    /// Entries that bear on `line`, best first. By words alone while no model is in memory; with one
    /// the first `BY_WORDS` of those, then the closest in meaning, then the other hits by words.
    pub fn recall(
        &self,
        line: &str,
        kind: Option<MemoryKind>,
        limit: usize,
    ) -> Result<Vec<MemoryHit>, MemoryError> {
        let limit = limit.max(1);
        let mut hits = self.by_words(line, kind, limit)?;
        let near = self.near(line, kind, LEAST, limit)?;
        if near.is_empty() {
            return Ok(hits);
        }
        let others = hits.split_off(hits.len().min(BY_WORDS));
        let state = self.fresh()?;
        for near in near {
            if hits.iter().all(|hit| id(&hit.entry) != near)
                && let Some(entry) = entry(&state, &near)
            {
                let snippet = String::new();
                hits.push(MemoryHit { entry, snippet });
            }
        }
        for other in others {
            if hits.iter().all(|hit| id(&hit.entry) != id(&other.entry)) {
                hits.push(other);
            }
        }
        hits.truncate(limit);
        Ok(hits)
    }

    /// Entries that share the line's words, then those that name what it names in other words.
    fn by_words(
        &self,
        line: &str,
        kind: Option<MemoryKind>,
        limit: usize,
    ) -> Result<Vec<MemoryHit>, MemoryError> {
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

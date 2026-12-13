//! The fake's resolved skills (ADR 0752): what a test set for an agent with `resolve_skills`, else
//! none, as endue AI answers `GET /api/v1/agents/{id}/skills/resolved`: the bare list.

use serde_json::Value;

use super::Seen;
use super::routes::{Answer, error, ok};
use super::state::State;

impl State {
    /// The skills `agent`'s runs resolve, as endue AI lists them.
    pub fn resolve_skills(&mut self, agent: &str, skills: Value) {
        self.resolved.insert(agent.to_owned(), skills);
    }
}

/// The answer to `seen`, when it reads an agent's resolved skills.
pub(super) fn answer(state: &State, seen: &Seen, parts: &[&str]) -> Option<Answer> {
    let ("GET", ["api", "v1", "agents", id, "skills", "resolved"]) = (seen.method.as_str(), parts)
    else {
        return None;
    };
    if state.agent(id).is_none() {
        return Some(error(404, "NOT_FOUND", "Agent not found"));
    }
    Some(ok(state
        .resolved
        .get(*id)
        .cloned()
        .unwrap_or_else(|| Value::Array(Vec::new()))))
}

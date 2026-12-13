//! The fake's channel pairings (ADR 0747): an agent's pairings read, one turned on or off or
//! removed. A body a test set for the list's path (`State::answer_at`) is answered as it is, as the
//! board reads it.

use serde_json::{Value, json};

use super::Seen;
use super::routes::{Answer, error, ok};
use super::state::State;

impl State {
    /// Seed a channel pairing of `agent`'s: its id, provider and name, active.
    pub fn add_pairing(&mut self, agent: &str, id: &str, provider: &str, name: &str) {
        self.pairings.push(json!({
            "id": id, "agent_id": agent, "provider": provider, "display_name": name,
            "server_name": null, "status": "active", "last_active_at": null
        }));
    }
}

/// The answer to `seen`, when it is one of an agent's pairing routes.
pub(super) fn answer(state: &mut State, seen: &Seen, parts: &[&str]) -> Option<Answer> {
    let ["api", "v1", "agents", agent, "channel-pairings", rest @ ..] = parts else {
        return None;
    };
    let agent = (*agent).to_owned();
    match state.agent(&agent) {
        None => return Some(error(404, "NOT_FOUND", "Agent not found")),
        Some(found) if found.foreign => return Some(error(403, "FORBIDDEN", "Access denied")),
        Some(_) => {}
    }
    Some(match (seen.method.as_str(), rest) {
        ("GET", []) => match state.answers.get(&seen.path) {
            Some(body) => ok(body.clone()),
            None => {
                let pairings: Vec<Value> = state
                    .pairings
                    .iter()
                    .filter(|p| p["agent_id"] == agent.as_str())
                    .cloned()
                    .collect();
                ok(json!({ "pairings": pairings, "total": pairings.len() }))
            }
        },
        ("PATCH", [id]) => {
            let status = seen.body["status"].as_str().unwrap_or_default().to_owned();
            if !["active", "inactive"].contains(&status.as_str()) {
                return Some(error(
                    400,
                    "VALIDATION_ERROR",
                    "status is active or inactive",
                ));
            }
            match state
                .pairings
                .iter_mut()
                .find(|p| p["agent_id"] == agent.as_str() && p["id"] == *id)
            {
                Some(found) => {
                    found["status"] = json!(status);
                    ok(found.clone())
                }
                None => error(404, "NOT_FOUND", "pairing not found"),
            }
        }
        ("DELETE", [id]) => {
            let before = state.pairings.len();
            state
                .pairings
                .retain(|p| !(p["agent_id"] == agent.as_str() && p["id"] == *id));
            if state.pairings.len() == before {
                error(404, "NOT_FOUND", "pairing not found")
            } else {
                ok(json!({ "pairing_id": id, "status": "revoked" }))
            }
        }
        _ => error(404, "NOT_FOUND", "No such route"),
    })
}

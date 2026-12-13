//! The fake's agent memories (ADR 0743), as ai-agent-service keeps them: a page the newest first,
//! narrowed by kind or a search; one added by hand; its words, pin or archive changed; one deleted;
//! a promise moved on. A body a test set for the list's path (`State::answer_at`) is answered as it
//! is, as the board's counts read it.

use serde_json::{Value, json};

use super::Seen;
use super::routes::{Answer, error, ok};
use super::state::State;

fn envelope(body: Value) -> Answer {
    ok(json!({ "success": true, "data": body }))
}

impl State {
    /// Seed a memory of `agent`'s: its kind and words, with an id, scope agent and times added; its id.
    pub fn add_memory(&mut self, agent: &str, category: &str, text: &str) -> String {
        let id = format!("mem_{:026}", self.memories.len() + 1);
        let at = self.tick();
        let keyed = matches!(category, "semantic" | "procedural");
        self.memories.insert(
            0,
            json!({
                "id": id, "agent_id": agent, "scope": "agent", "scope_ref": null,
                "category": category, "key": if keyed { json!(format!("key-{id}")) } else { Value::Null },
                "value": { "text": text },
                "status": if category == "prospective" { json!("open") } else { Value::Null },
                "pinned": false, "source": "manual", "archived_at": null,
                "created_at": at, "updated_at": at,
            }),
        );
        id
    }
}

/// The answer to `seen`, when it is one of an agent's memory routes.
pub(super) fn answer(state: &mut State, seen: &Seen, parts: &[&str]) -> Option<Answer> {
    let ["api", "v1", "ai", "agents", agent, "memories", rest @ ..] = parts else {
        return None;
    };
    let agent = (*agent).to_owned();
    match state.agent(&agent) {
        None => return Some(error(404, "NOT_FOUND", "agent not found")),
        Some(found) if found.foreign => return Some(error(404, "NOT_FOUND", "agent not found")),
        Some(_) => {}
    }
    Some(match (seen.method.as_str(), rest) {
        ("GET", []) => match state.answers.get(&seen.path) {
            Some(body) => ok(body.clone()),
            None => list(state, seen, &agent),
        },
        ("POST", []) => create(state, &seen.body, &agent),
        ("PATCH", [id]) => update(state, &seen.body, &agent, id),
        ("DELETE", [id]) => {
            let before = state.memories.len();
            state
                .memories
                .retain(|m| !(m["id"] == *id && m["agent_id"] == agent.as_str()));
            if state.memories.len() == before {
                error(404, "NOT_FOUND", "memory not found")
            } else {
                (204, None)
            }
        }
        ("POST", [id, "transitions"]) => transition(state, &seen.body, &agent, id),
        _ => error(404, "NOT_FOUND", "No such route"),
    })
}

fn list(state: &State, seen: &Seen, agent: &str) -> Answer {
    let category = seen.query.get("category");
    let q = seen.query.get("q").map(|q| q.to_lowercase());
    let page: usize = seen
        .query
        .get("page")
        .and_then(|p| p.parse().ok())
        .unwrap_or(1)
        .max(1);
    let limit: usize = seen
        .query
        .get("limit")
        .and_then(|l| l.parse().ok())
        .unwrap_or(50)
        .clamp(1, 100);
    let matching: Vec<&Value> = state
        .memories
        .iter()
        .filter(|m| m["agent_id"] == agent)
        .filter(|m| category.is_none_or(|c| m["category"] == c.as_str()))
        .filter(|m| {
            q.as_ref().is_none_or(|q| {
                let text = m["value"]["text"]
                    .as_str()
                    .unwrap_or_default()
                    .to_lowercase();
                text.contains(q.as_str())
            })
        })
        .collect();
    let items: Vec<Value> = matching
        .iter()
        .skip((page - 1) * limit)
        .take(limit)
        .map(|m| (*m).clone())
        .collect();
    envelope(json!({ "items": items, "total": matching.len() }))
}

fn create(state: &mut State, body: &Value, agent: &str) -> Answer {
    let category = body["category"].as_str().unwrap_or_default();
    let text = body["value"]["text"].as_str().unwrap_or_default();
    if body["scope"] != "agent" || text.is_empty() {
        return error(400, "BAD_REQUEST", "scope and value are required");
    }
    let keyed = matches!(category, "semantic" | "procedural");
    if keyed && body["key"].as_str().is_none_or(str::is_empty) {
        return error(
            400,
            "BAD_REQUEST",
            &format!("key is required for {category} memory"),
        );
    }
    let id = state.add_memory(agent, category, text);
    let Some(memory) = state.memories.iter_mut().find(|m| m["id"] == id.as_str()) else {
        return error(500, "INTERNAL", "memory lost");
    };
    if keyed {
        memory["key"] = body["key"].clone();
    }
    memory["pinned"] = json!(body["pinned"].as_bool().unwrap_or(false));
    let made = memory.clone();
    (201, Some(json!({ "success": true, "data": made })))
}

fn update(state: &mut State, body: &Value, agent: &str, id: &str) -> Answer {
    let at = state.tick();
    let Some(memory) = state
        .memories
        .iter_mut()
        .find(|m| m["id"] == id && m["agent_id"] == agent)
    else {
        return error(404, "NOT_FOUND", "memory not found");
    };
    let mut changed = false;
    if let Some(text) = body["value"]["text"].as_str() {
        memory["value"] = json!({ "text": text });
        changed = true;
    }
    if let Some(pinned) = body["pinned"].as_bool() {
        memory["pinned"] = json!(pinned);
        changed = true;
    }
    if let Some(archived) = body["archived"].as_bool() {
        memory["archived_at"] = if archived { json!(at) } else { Value::Null };
        changed = true;
    }
    if !changed {
        return error(
            400,
            "BAD_REQUEST",
            "nothing to update (value, pinned or archived required)",
        );
    }
    memory["updated_at"] = json!(at);
    envelope(memory.clone())
}

fn transition(state: &mut State, body: &Value, agent: &str, id: &str) -> Answer {
    let Some(memory) = state
        .memories
        .iter_mut()
        .find(|m| m["id"] == id && m["agent_id"] == agent)
    else {
        return error(404, "NOT_FOUND", "memory not found");
    };
    if memory["category"] != "prospective" {
        return error(400, "BAD_REQUEST", "only prospective memory has a status");
    }
    if matches!(
        memory["status"].as_str(),
        Some("done" | "cancelled" | "failed")
    ) {
        return error(409, "CONFLICT", "commitment already ended");
    }
    memory["status"] = body["status"].clone();
    envelope(memory.clone())
}

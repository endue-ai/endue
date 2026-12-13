//! The fake's answers for what an agent can do (ADR 0744): a trait set whole, a skill turned on or
//! off or taken off, the person's installed skills, and one of them bound to an agent.

use serde_json::{Value, json};

use super::Seen;
use super::routes::{Answer, error, ok};
use super::state::{FakeAgent, State};

impl State {
    /// Seed one of the person's installed skills, by its registry id, name and description.
    pub fn add_installed_skill(&mut self, id: &str, name: &str, description: &str) {
        self.installed_skills.push(json!({
            "id": format!("ins_{id}"), "skill_id": id,
            "skill": { "id": id, "name": id, "display_name": name, "description": description,
                       "icon": null, "status": "active" }
        }));
    }
}

/// `GET /api/v1/me/skills` and `POST …/skills/register-from-registry`, which read the person's
/// installations.
pub(super) fn answer(state: &mut State, seen: &Seen, parts: &[&str]) -> Option<Answer> {
    match (seen.method.as_str(), parts) {
        ("GET", ["api", "v1", "me", "skills"]) => Some(ok(json!({
            "data": state.installed_skills, "meta": { "request_id": "req_fake" }
        }))),
        (
            "POST",
            [
                "api",
                "v1",
                "agents",
                id,
                "skills",
                "register-from-registry",
            ],
        ) => {
            let wanted = seen.body["registry_skill_id"]
                .as_str()
                .unwrap_or_default()
                .to_owned();
            let Some(skill) = state
                .installed_skills
                .iter()
                .find(|i| i["skill"]["id"] == wanted.as_str())
                .map(|i| i["skill"].clone())
            else {
                return Some(error(404, "NOT_FOUND", "skill is not installed"));
            };
            let Some(agent) = state.agent_mut(id) else {
                return Some(error(404, "NOT_FOUND", "Agent not found"));
            };
            if agent
                .skills
                .iter()
                .any(|b| b["registry_skill_id"] == wanted.as_str())
            {
                return Some(error(409, "CONFLICT", "skill already bound"));
            }
            let binding = json!({
                "id": format!("bind_{}", agent.skills.len() + 1), "agent_id": id,
                "skill_id": format!("local_{wanted}"), "skill_slug": skill["name"],
                "skill_name": skill["display_name"], "registry_skill_id": wanted,
                "connection_id": null, "pin_version": null, "config": {}, "enabled": true
            });
            agent.skills.push(binding.clone());
            Some((201, Some(binding)))
        }
        _ => None,
    }
}

pub(super) fn put_trait(agent: &mut FakeAgent, key: &str, body: &Value, at: String) -> Answer {
    if !crate::TRAIT_KEYS.contains(&key) {
        return error(400, "VALIDATION_ERROR", "unknown trait");
    }
    let Some(enabled) = body["enabled"].as_bool() else {
        return error(400, "VALIDATION_ERROR", "enabled is required");
    };
    let row = json!({
        "trait_key": key, "enabled": enabled,
        "params": body.get("params").cloned().unwrap_or_else(|| json!({})), "updated_at": at
    });
    match agent.traits.iter_mut().find(|t| t["trait_key"] == key) {
        Some(found) => *found = row.clone(),
        None => agent.traits.push(row.clone()),
    }
    ok(json!({ "trait": row }))
}

pub(super) fn set_skill(agent: &mut FakeAgent, binding: &str, body: &Value) -> Answer {
    let Some(enabled) = body["enabled"].as_bool() else {
        return error(400, "VALIDATION_ERROR", "enabled is required");
    };
    match agent.skills.iter_mut().find(|b| b["id"] == binding) {
        Some(found) => {
            found["enabled"] = json!(enabled);
            ok(found.clone())
        }
        None => error(404, "NOT_FOUND", "binding not found"),
    }
}

pub(super) fn remove_skill(agent: &mut FakeAgent, binding: &str) -> Answer {
    let before = agent.skills.len();
    agent.skills.retain(|b| b["id"] != binding);
    if agent.skills.len() == before {
        error(404, "NOT_FOUND", "binding not found")
    } else {
        (204, None)
    }
}

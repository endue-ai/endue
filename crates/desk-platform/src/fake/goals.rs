//! The fake's goal drafts (ADR 0749): a draft queued for a goal and followed, canceled or marked
//! shown; a test moves it on (`advance_goal`, `finish_goal`, `fail_goal`); the drafted agent read,
//! approved (which adds the agent) or declined. `goals_off` answers every path as endue AI does
//! while goal drafts are off, and `goal_refusal` answers the next new draft with a 429.

use serde_json::{Value, json};

use super::Seen;
use super::routes::{Answer, error, ok};
use super::state::State;

impl State {
    /// Move draft `job` to its `step` (1 to 3) of drafting.
    pub fn advance_goal(&mut self, job: &str, step: u8) {
        if let Some(found) = self.goal_jobs.iter_mut().find(|j| j["job_id"] == job) {
            found["status"] = json!("working");
            found["step"] = json!(step);
            found["ahead"] = json!(0);
        }
    }

    /// Finish draft `job` with an agent named `name` doing `role`; the definition's id.
    pub fn finish_goal(&mut self, job: &str, name: &str, role: &str) -> String {
        let id = format!("gdf_{:04}", self.goal_definitions.len() + 1);
        let at = self.tick();
        let goal = self
            .goal_jobs
            .iter()
            .find(|j| j["job_id"] == job)
            .map_or(Value::Null, |j| j["goal"].clone());
        self.goal_definitions.push(json!({
            "goal_definition_id": id, "goal": goal, "status": "draft", "agent_id": null,
            "expires_at": "2099-01-01T00:00:00Z",
            "spec": {
                "name": name, "description": format!("{name}, drafted from a goal"), "role": role,
                "instructions": "Work toward the goal; ask before sending anything.",
                "language": "en", "tool_groups": ["browser"], "skill_names": ["news-digest"],
                "connection_ids": ["conn_gmail"],
                "autonomy": { "objective": goal, "max_children": 3, "minimum_interval_minutes": 60 }
            },
            "skills": [{ "registry_skill_id": "sk_1", "registry_version_id": "skv_1",
                "name": "news-digest", "description": "Sums up the news", "version": "1.0.0" }],
            "connections": [{ "id": "conn_gmail", "name": "Gmail", "type": "gmail" }]
        }));
        if let Some(found) = self.goal_jobs.iter_mut().find(|j| j["job_id"] == job) {
            found["status"] = json!("done");
            found["step"] = Value::Null;
            found["goal_definition_id"] = json!(id);
            found["finished_at"] = json!(at);
        }
        id
    }

    /// Fail draft `job` with `code` (limit, unavailable, invalid, expired).
    pub fn fail_goal(&mut self, job: &str, code: &str) {
        if let Some(found) = self.goal_jobs.iter_mut().find(|j| j["job_id"] == job) {
            found["status"] = json!("failed");
            found["step"] = Value::Null;
            found["error"] = json!({ "code": code, "resets_at": "2026-12-14T00:00:00Z" });
        }
    }
}

/// The answer to `seen`, when it is one of the goal paths.
pub(super) fn answer(state: &mut State, seen: &Seen, parts: &[&str]) -> Option<Answer> {
    let ["api", "v1", "ai", "goal-definitions", rest @ ..] = parts else {
        return None;
    };
    if state.goals_off {
        return Some(error(
            404,
            "GOAL_DEFINITION_DISABLED",
            "Goal definitions are not available",
        ));
    }
    let envelope = |data: Value| ok(json!({ "success": true, "data": data }));
    Some(match (seen.method.as_str(), rest) {
        ("GET", ["jobs"]) => envelope(Value::Array(state.goal_jobs.clone())),
        ("POST", ["jobs"]) => {
            let goal = seen.body["goal"]
                .as_str()
                .unwrap_or_default()
                .trim()
                .to_owned();
            let locale = seen.body["locale"].as_str().unwrap_or_default();
            if goal.is_empty() || goal.chars().count() > 2000 || !["ko", "en"].contains(&locale) {
                return Some(error(
                    400,
                    "VALIDATION_ERROR",
                    "goal and locale (ko or en) required",
                ));
            }
            if let Some(code) = state.goal_refusal.take() {
                return Some(error(429, &code, "Too many drafts"));
            }
            let ahead = state
                .goal_jobs
                .iter()
                .filter(|j| j["status"] == "queued" || j["status"] == "working")
                .count();
            let at = state.tick();
            let job = json!({
                "job_id": format!("gdj_{:04}", state.goal_jobs.len() + 1), "goal": goal,
                "status": "queued", "step": null, "ahead": ahead, "goal_definition_id": null,
                "error": null, "retry_of": seen.body.get("retry_of").cloned().unwrap_or(Value::Null),
                "created_at": at, "started_at": null, "finished_at": null, "seen": false
            });
            state.goal_jobs.insert(0, job.clone());
            return Some((202, Some(json!({ "success": true, "data": job }))));
        }
        ("GET", ["jobs", id]) => match state.goal_jobs.iter().find(|j| j["job_id"] == *id) {
            Some(job) => envelope(job.clone()),
            None => error(404, "NOT_FOUND", "Draft not found"),
        },
        ("POST", ["jobs", id, action @ ("cancel" | "ack")]) => {
            match state.goal_jobs.iter_mut().find(|j| j["job_id"] == *id) {
                Some(job) => {
                    if *action == "ack" {
                        job["seen"] = json!(true);
                    } else if job["status"] == "queued" || job["status"] == "working" {
                        job["status"] = json!("canceled");
                    }
                    envelope(job.clone())
                }
                None => error(404, "NOT_FOUND", "Draft not found"),
            }
        }
        ("GET", [id]) => match state
            .goal_definitions
            .iter()
            .find(|d| d["goal_definition_id"] == *id)
        {
            Some(found) => envelope(found.clone()),
            None => error(404, "NOT_FOUND", "Definition not found"),
        },
        ("POST", [id, action @ ("approve" | "decline")]) => {
            let Some(at) = state
                .goal_definitions
                .iter()
                .position(|d| d["goal_definition_id"] == *id)
            else {
                return Some(error(404, "NOT_FOUND", "Definition not found"));
            };
            if state.goal_definitions[at]["status"] != "draft" {
                return Some(error(409, "CONFLICT", "The draft was already decided"));
            }
            if *action == "approve" {
                let spec = state.goal_definitions[at]["spec"].clone();
                let agent = state.add_agent(
                    spec["name"].as_str().unwrap_or("Agent"),
                    spec["role"].as_str().unwrap_or_default(),
                );
                state.goal_definitions[at]["status"] = json!("approved");
                state.goal_definitions[at]["agent_id"] = json!(agent);
            } else {
                state.goal_definitions[at]["status"] = json!("declined");
            }
            envelope(state.goal_definitions[at].clone())
        }
        _ => error(404, "NOT_FOUND", "No such route"),
    })
}

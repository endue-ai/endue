//! The fake's files and themes (ADR 0748): an agent's files a page at a time, the most recently
//! changed first, and its theme replaced whole. A body a test set for the path
//! (`State::answer_at`) is answered as it is, as the board reads it; with no file and no theme kept
//! the board's answer stands.

use serde_json::{Value, json};

use super::Seen;
use super::routes::{Answer, error, ok};
use super::state::State;

impl State {
    /// Seed a file `agent` made: its name, media type and size; changed now.
    pub fn add_file(&mut self, agent: &str, filename: &str, content_type: &str, size: u64) {
        let at = self.tick();
        let n = self.files.len() + 1;
        self.files.push(json!({
            "id": format!("art_{n:04}"), "agent_id": agent, "filename": filename,
            "path": format!("/{filename}"), "content_type": content_type, "size_bytes": size,
            "description": null, "created_at": at, "updated_at": at
        }));
    }
}

/// The answer to `seen`, when it reads files or writes or reads a kept theme.
pub(super) fn answer(state: &mut State, seen: &Seen, parts: &[&str]) -> Option<Answer> {
    if seen.method == "GET" && state.answers.contains_key(&seen.path) {
        return None;
    }
    match (seen.method.as_str(), parts) {
        ("GET", ["api", "v1", "artifacts"]) if !state.files.is_empty() => Some(files(state, seen)),
        ("GET", ["api", "v1", "agents", id, "theme"]) => {
            let theme = state.themes.get(*id)?.clone();
            Some(ok(
                json!({ "data": { "supported": true, "saved": true, "theme": theme } }),
            ))
        }
        ("PUT", ["api", "v1", "agents", id, "theme"]) => {
            match state.agent(id) {
                None => return Some(error(404, "NOT_FOUND", "Agent not found")),
                Some(found) if found.foreign => {
                    return Some(error(403, "FORBIDDEN", "Access denied"));
                }
                Some(_) => {}
            }
            let doc = &seen.body;
            let wallpaper = &doc["wallpaper"];
            let fits = doc["v"] == 1
                && doc["accent"].as_str().is_some_and(|a| !a.is_empty())
                && (wallpaper.is_null()
                    || (wallpaper["manifest"].is_object()
                        && wallpaper["source"]["kind"].is_string()
                        && wallpaper["source"]["id"].is_string()));
            if !fits {
                return Some(error(
                    400,
                    "VALIDATION_ERROR",
                    "theme is not one endue AI keeps",
                ));
            }
            state.themes.insert((*id).to_owned(), doc.clone());
            Some(ok(
                json!({ "data": { "supported": true, "saved": true, "theme": doc } }),
            ))
        }
        _ => None,
    }
}

fn files(state: &State, seen: &Seen) -> Answer {
    let number = |key: &str, default: usize| {
        seen.query
            .get(key)
            .and_then(|v| v.parse::<usize>().ok())
            .filter(|n| *n > 0)
            .unwrap_or(default)
    };
    let (page, limit) = (number("page", 1), number("limit", 20));
    let mut mine: Vec<&Value> = state
        .files
        .iter()
        .filter(|f| {
            seen.query
                .get("agent_id")
                .is_none_or(|a| f["agent_id"] == a.as_str())
        })
        .collect();
    mine.sort_by(|a, b| b["updated_at"].as_str().cmp(&a["updated_at"].as_str()));
    let total = mine.len();
    let rows: Vec<Value> = mine
        .into_iter()
        .skip((page - 1) * limit)
        .take(limit)
        .cloned()
        .collect();
    let pagination = json!({ "total": total, "page": page, "limit": limit,
        "has_next_page": page * limit < total });
    ok(json!({ "data": rows, "meta": { "pagination": pagination } }))
}

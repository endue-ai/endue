//! The fake's agent documents (ADR 0746), as knowledge-service keeps them through the gateway:
//! collections, a collection's documents, text added once per idempotency key, a new version, a
//! document used or not, archived or restored, deleted, and one version's text. Every change checks
//! the document's version (`expected_version`) and answers 409 when it moved on.

use serde_json::{Value, json};

use super::Seen;
use super::routes::{Answer, error, ok};
use super::state::State;

fn data(body: Value) -> Answer {
    ok(json!({ "data": body, "meta": { "request_id": "req_fake" } }))
}

impl State {
    /// Seed a text document of `agent`'s in its first collection (made when it has none): its id.
    pub fn add_document(&mut self, agent: &str, title: &str, content: &str) -> String {
        let collection = self.first_collection(agent);
        let id = format!("kd_{}", self.knowledge_documents.len() + 1);
        let at = self.tick();
        self.knowledge_versions.push(json!({
            "knowledge_document_version_id": format!("{id}_v1"), "knowledge_document_id": id,
            "title": title, "version_no": 1, "content": content, "created_at": at
        }));
        self.knowledge_documents.push(json!({
            "knowledge_document_id": id, "agent_id": agent, "knowledge_collection_id": collection,
            "title": title, "source_kind": "text", "status": "ready", "access_status": "available",
            "enabled": true, "pinned": false, "row_version": 1, "archived_at": null,
            "latest_version_id": format!("{id}_v1"), "searchable_version_id": format!("{id}_v1"),
            "index_status": "ready", "latest_version_no": 1, "searchable_version_no": 1,
            "created_at": at, "updated_at": at
        }));
        id
    }

    fn first_collection(&mut self, agent: &str) -> String {
        if let Some(found) = self
            .knowledge_collections
            .iter()
            .find(|c| c["agent_id"] == agent)
        {
            return found["knowledge_collection_id"]
                .as_str()
                .unwrap_or_default()
                .to_owned();
        }
        let id = format!("kc_{}", self.knowledge_collections.len() + 1);
        self.knowledge_collections.push(json!({
            "knowledge_collection_id": id, "agent_id": agent, "name": "My documents", "enabled": true
        }));
        id
    }
}

/// The answer to `seen`, when it is one of an agent's knowledge routes.
pub(super) fn answer(state: &mut State, seen: &Seen, parts: &[&str]) -> Option<Answer> {
    let ["api", "v1", "agents", agent, "knowledge", rest @ ..] = parts else {
        return None;
    };
    let agent = (*agent).to_owned();
    match state.agent(&agent) {
        None => return Some(error(404, "NOT_FOUND", "Agent not found")),
        Some(found) if found.foreign => return Some(error(403, "FORBIDDEN", "Access denied")),
        Some(_) => {}
    }
    let body = &seen.body;
    Some(match (seen.method.as_str(), rest) {
        ("GET", ["collections"]) => data(json!(
            state
                .knowledge_collections
                .iter()
                .filter(|c| c["agent_id"] == agent.as_str())
                .cloned()
                .collect::<Vec<_>>()
        )),
        ("POST", ["collections"]) => {
            let id = format!("kc_{}", state.knowledge_collections.len() + 1);
            let made = json!({ "knowledge_collection_id": id, "agent_id": agent,
                               "name": body["name"], "enabled": true });
            state.knowledge_collections.push(made.clone());
            (201, Some(json!({ "data": made })))
        }
        ("GET", ["collections", collection, "documents"]) => data(json!(
            state
                .knowledge_documents
                .iter()
                .filter(|d| d["knowledge_collection_id"] == *collection)
                .cloned()
                .collect::<Vec<_>>()
        )),
        ("POST", ["collections", _, "documents"]) => {
            let Some(key) = seen.headers.get("idempotency-key").cloned() else {
                return Some(error(
                    400,
                    "VALIDATION_ERROR",
                    "Idempotency-Key is required",
                ));
            };
            if let Some(done) = state.knowledge_keys.get(&key) {
                return Some((202, Some(json!({ "data": done }))));
            }
            let (Some(title), Some(content)) = (body["title"].as_str(), body["content"].as_str())
            else {
                return Some(error(
                    400,
                    "VALIDATION_ERROR",
                    "title and content are required",
                ));
            };
            let (title, content) = (title.to_owned(), content.to_owned());
            let id = state.add_document(&agent, &title, &content);
            let accepted = json!({ "document_id": id, "document_version_id": format!("{id}_v1"), "status": "queued" });
            state.knowledge_keys.insert(key, accepted.clone());
            (202, Some(json!({ "data": accepted })))
        }
        ("PUT", ["documents", id, "content"]) => replace(state, id, body),
        ("PATCH", ["documents", id]) => {
            let at = state.tick();
            let Some(doc) = current(state, id, body) else {
                return Some(conflict_or_missing(state, id));
            };
            if let Some(on) = body["enabled"].as_bool() {
                doc["enabled"] = json!(on);
            } else if let Some(away) = body["archived"].as_bool() {
                doc["archived_at"] = if away { json!(at) } else { Value::Null };
            } else {
                return Some(error(400, "VALIDATION_ERROR", "nothing to change"));
            }
            doc["row_version"] = json!(doc["row_version"].as_u64().unwrap_or(0) + 1);
            doc["updated_at"] = json!(at);
            data(doc.clone())
        }
        ("DELETE", ["documents", id]) => {
            if current(state, id, body).is_none() {
                return Some(conflict_or_missing(state, id));
            }
            state
                .knowledge_documents
                .retain(|d| d["knowledge_document_id"] != *id);
            (204, None)
        }
        ("GET", ["documents", _, "versions", version]) => match state
            .knowledge_versions
            .iter()
            .find(|v| v["knowledge_document_version_id"] == *version)
        {
            Some(found) => data(found.clone()),
            None => error(404, "NOT_FOUND", "version not found"),
        },
        _ => error(404, "NOT_FOUND", "No such route"),
    })
}

/// The document `id`, when the change names the version it has now.
fn current<'a>(state: &'a mut State, id: &str, body: &Value) -> Option<&'a mut Value> {
    state
        .knowledge_documents
        .iter_mut()
        .find(|d| d["knowledge_document_id"] == id && d["row_version"] == body["expected_version"])
}

fn conflict_or_missing(state: &State, id: &str) -> Answer {
    if state
        .knowledge_documents
        .iter()
        .any(|d| d["knowledge_document_id"] == id)
    {
        error(409, "CONFLICT", "the document changed meanwhile")
    } else {
        error(404, "NOT_FOUND", "document not found")
    }
}

fn replace(state: &mut State, id: &str, body: &Value) -> Answer {
    let at = state.tick();
    let (Some(title), Some(content)) = (body["title"].as_str(), body["content"].as_str()) else {
        return error(400, "VALIDATION_ERROR", "title and content are required");
    };
    let (title, content) = (title.to_owned(), content.to_owned());
    let Some(doc) = current(state, id, body) else {
        return conflict_or_missing(state, id);
    };
    let no = doc["latest_version_no"].as_u64().unwrap_or(0) + 1;
    let version = format!("{id}_v{no}");
    doc["title"] = json!(title);
    doc["latest_version_id"] = json!(version);
    doc["searchable_version_id"] = json!(version);
    doc["latest_version_no"] = json!(no);
    doc["searchable_version_no"] = json!(no);
    doc["row_version"] = json!(doc["row_version"].as_u64().unwrap_or(0) + 1);
    doc["updated_at"] = json!(at);
    state.knowledge_versions.push(json!({
        "knowledge_document_version_id": version, "knowledge_document_id": id, "title": title,
        "version_no": no, "content": content, "created_at": at
    }));
    (
        202,
        Some(
            json!({ "data": { "document_id": id, "document_version_id": version, "status": "queued" } }),
        ),
    )
}

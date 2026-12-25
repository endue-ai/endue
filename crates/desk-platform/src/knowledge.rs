//! An agent's documents (endue.ai's personal knowledge), as the window's Studio inspector reads and
//! changes them (ADR 0746): the agent's collections and the first one's documents, a text document
//! added or saved as a new version, a document used in answers or not, archived, restored or
//! deleted, and one version's text. Every change carries the document's version (`row_version`),
//! as endue AI asks; adding text carries an idempotency key, one per act of the person's.

use desk_sys::net::{MAX_BODY_BYTES, Method};
use serde::Deserialize;
use serde_json::{Value, json};

use crate::agents::agent_path;
use crate::http::{encode, unwrap, with_query};
use crate::{ErrorKind, Platform, PlatformError, Result};

/// The most text one document holds, in bytes: endue AI's 512 KB.
pub const MAX_KNOWLEDGE_TEXT: usize = 512 * 1024;
/// The longest title of a document.
pub const MAX_KNOWLEDGE_TITLE: usize = 200;

/// A collection of the agent's documents.
#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
pub struct KnowledgeCollection {
    pub knowledge_collection_id: String,
    #[serde(default)]
    pub name: Option<String>,
}

/// One document, as the inspector shows it.
#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
pub struct KnowledgeDocument {
    pub knowledge_document_id: String,
    #[serde(default)]
    pub title: String,
    #[serde(default)]
    pub status: String,
    #[serde(default)]
    pub enabled: bool,
    #[serde(default)]
    pub row_version: u64,
    #[serde(default)]
    pub archived_at: Option<String>,
    #[serde(default)]
    pub latest_version_id: Option<String>,
    #[serde(default)]
    pub searchable_version_id: Option<String>,
    #[serde(default)]
    pub index_status: Option<String>,
    #[serde(default)]
    pub latest_version_no: Option<u64>,
    #[serde(default)]
    pub searchable_version_no: Option<u64>,
    #[serde(default)]
    pub updated_at: Option<String>,
}

/// One version of a document, with its text.
#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
pub struct KnowledgeVersion {
    #[serde(default)]
    pub title: String,
    #[serde(default)]
    pub version_no: Option<u64>,
    #[serde(default)]
    pub content: String,
}

/// One change to a document beyond its text.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum KnowledgeChange {
    Enabled(bool),
    Archived(bool),
}

fn invalid(message: &str) -> PlatformError {
    PlatformError::new(ErrorKind::Invalid, message)
}

/// A document's title and text, as endue AI takes them.
fn text(title: &str, content: &str) -> Result<Value> {
    let title = title.trim();
    if title.is_empty() || title.chars().count() > MAX_KNOWLEDGE_TITLE {
        return Err(invalid("A document's title has 1 to 200 characters"));
    }
    if content.trim().is_empty() || content.len() > MAX_KNOWLEDGE_TEXT {
        return Err(invalid("A document's text has 1 byte to 512 KB"));
    }
    Ok(json!({ "title": title, "content": content }))
}

fn base(agent_id: &str) -> String {
    format!("{}/knowledge", agent_path(agent_id))
}

impl Platform {
    /// The agent's collections; the inspector uses the first, as endue.ai does.
    pub fn knowledge_collections(&self, agent_id: &str) -> Result<Vec<KnowledgeCollection>> {
        let path = with_query(
            &format!("{}/collections", base(agent_id)),
            &[("limit", Some("50".to_owned()))],
        );
        self.read(Method::Get, &path, None, "the collections")
    }

    /// Make a collection for the agent's documents.
    pub fn create_knowledge_collection(
        &self,
        agent_id: &str,
        name: &str,
    ) -> Result<KnowledgeCollection> {
        self.read(
            Method::Post,
            &format!("{}/collections", base(agent_id)),
            Some(&json!({ "name": name })),
            "the collection",
        )
    }

    /// A collection's documents, at most 200.
    pub fn knowledge_documents(
        &self,
        agent_id: &str,
        collection_id: &str,
    ) -> Result<Vec<KnowledgeDocument>> {
        let path = with_query(
            &format!(
                "{}/collections/{}/documents",
                base(agent_id),
                encode(collection_id)
            ),
            &[("limit", Some("200".to_owned()))],
        );
        self.read(Method::Get, &path, None, "the documents")
    }

    /// Send `body` to `path` once, with the person's act's idempotency key.
    fn once_only(&self, method: Method, path: &str, body: &Value, key: &str) -> Result<()> {
        let mut request = self.request(method, path, Some(body), self.timeout, "application/json");
        request
            .headers
            .insert("idempotency-key".to_owned(), key.to_owned());
        let reply = self.authenticated(request, MAX_BODY_BYTES)?;
        if !reply.body.iter().all(u8::is_ascii_whitespace) {
            let value: Value = serde_json::from_slice(&reply.body)
                .map_err(|e| PlatformError::unexpected("the document", e))?;
            unwrap(value)?;
        }
        Ok(())
    }

    /// Add a text document to the collection; endue AI indexes it in the background.
    pub fn add_knowledge_text(
        &self,
        agent_id: &str,
        collection_id: &str,
        title: &str,
        content: &str,
        key: &str,
    ) -> Result<()> {
        let body = text(title, content)?;
        let path = format!(
            "{}/collections/{}/documents",
            base(agent_id),
            encode(collection_id)
        );
        self.once_only(Method::Post, &path, &body, key)
    }

    /// Save a document's text as a new version.
    pub fn replace_knowledge_text(
        &self,
        agent_id: &str,
        document_id: &str,
        title: &str,
        content: &str,
        expected_version: u64,
        key: &str,
    ) -> Result<()> {
        let mut body = text(title, content)?;
        body["expected_version"] = json!(expected_version);
        let path = format!(
            "{}/documents/{}/content",
            base(agent_id),
            encode(document_id)
        );
        self.once_only(Method::Put, &path, &body, key)
    }

    /// Use a document in answers or not, or archive or restore it.
    pub fn change_knowledge(
        &self,
        agent_id: &str,
        document_id: &str,
        change: KnowledgeChange,
        expected_version: u64,
    ) -> Result<KnowledgeDocument> {
        let body = match change {
            KnowledgeChange::Enabled(on) => {
                json!({ "enabled": on, "expected_version": expected_version })
            }
            KnowledgeChange::Archived(away) => {
                json!({ "archived": away, "expected_version": expected_version })
            }
        };
        self.read(
            Method::Patch,
            &format!("{}/documents/{}", base(agent_id), encode(document_id)),
            Some(&body),
            "the document",
        )
    }

    /// Delete a document.
    pub fn delete_knowledge(
        &self,
        agent_id: &str,
        document_id: &str,
        expected_version: u64,
    ) -> Result<()> {
        self.send(
            Method::Delete,
            &format!("{}/documents/{}", base(agent_id), encode(document_id)),
            Some(&json!({ "expected_version": expected_version })),
        )
    }

    /// One version of a document, with its text.
    pub fn knowledge_version(
        &self,
        agent_id: &str,
        document_id: &str,
        version_id: &str,
    ) -> Result<KnowledgeVersion> {
        self.read(
            Method::Get,
            &format!(
                "{}/documents/{}/versions/{}",
                base(agent_id),
                encode(document_id),
                encode(version_id)
            ),
            None,
            "the document's text",
        )
    }
}

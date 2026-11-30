//! The space documents gateway contract from specs/platform/v0/space-documents.openapi.yaml.
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum DocumentStatus {
    Active,
    Archived,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Visibility {
    Public,
    Private,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum PostPolicy {
    Members,
    Managers,
}

#[derive(Debug, Default)]
pub struct DocumentQuery {
    pub q: Option<String>,
    pub status: Option<DocumentStatus>,
    pub limit: Option<u32>,
    pub offset: Option<u64>,
}

#[derive(Debug, Serialize, Default)]
pub struct DocumentSettings {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub visibility: Option<Visibility>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub post_policy: Option<PostPolicy>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub people: Option<Vec<String>>,
}

#[derive(Debug, Serialize, Default)]
pub struct NewDocument {
    pub title: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub body: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub icon: Option<String>,
    #[serde(flatten)]
    pub settings: DocumentSettings,
}

#[derive(Debug, Default, Serialize)]
pub struct DocumentEdit {
    pub base_revision: u64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub title: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub body: Option<String>,
    /// Omit to retain the icon; an explicit null clears it.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub icon: Option<Option<String>>,
}

#[derive(Debug, Deserialize, Serialize)]
pub struct DocumentAuthor {
    pub user_id: Option<String>,
    pub user_name: Option<String>,
    pub agent_name: Option<String>,
    pub kind: String,
}

#[derive(Debug, Deserialize, Serialize)]
pub struct DocumentRow {
    pub id: String,
    pub title: String,
    pub icon: Option<String>,
    pub updated_at: String,
    pub updated_by: Option<DocumentAuthor>,
    pub status: DocumentStatus,
    pub visibility: Visibility,
    pub post_policy: PostPolicy,
    pub revision: u64,
    pub can_edit: bool,
}

#[derive(Debug, Deserialize, Serialize)]
pub struct ListedDocument {
    #[serde(flatten)]
    pub row: DocumentRow,
    pub excerpt: String,
}

#[derive(Debug, Deserialize, Serialize)]
pub struct DocumentPage {
    pub items: Vec<ListedDocument>,
    pub total: u64,
    pub can_create: bool,
    pub can_manage: bool,
}

#[derive(Debug, Deserialize, Serialize)]
pub struct DocumentPerson {
    #[serde(alias = "subject_id")]
    pub user_id: String,
    pub display_name: String,
    pub is_owner: Option<bool>,
}

#[derive(Debug, Deserialize, Serialize)]
pub struct SpaceDocument {
    #[serde(flatten)]
    pub row: DocumentRow,
    pub space_id: String,
    pub body: String,
    pub can_manage: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub created_by: Option<DocumentAuthor>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub people: Option<Vec<DocumentPerson>>,
}

#[derive(Debug, Deserialize, Serialize)]
pub struct DocumentRevision {
    pub revision: u64,
    pub title: String,
    pub created_at: String,
    pub written_by: Option<DocumentAuthor>,
}

#[derive(Debug, Deserialize, Serialize)]
pub struct DocumentHistory {
    pub current_revision: u64,
    pub items: Vec<DocumentRevision>,
}

#[derive(Debug, Deserialize, Serialize)]
pub struct RevisionBody {
    #[serde(flatten)]
    pub revision: DocumentRevision,
    pub document_id: String,
    pub body: String,
}

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ProjectRights {
    pub can_manage: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub can_close: Option<bool>,
    pub can_create_ticket: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub is_owner: Option<bool>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Counts {
    pub total: u64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub todo: Option<u64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub in_progress: Option<u64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub review: Option<u64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub done: Option<u64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub closed: Option<u64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub running: Option<u64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Preview {
    pub key: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub title: Option<String>,
    pub state: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Project {
    pub id: String,
    pub space_id: String,
    pub code: String,
    pub name: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub description: Option<String>,
    pub status: String,
    pub revision: u64,
    pub is_default: bool,
    pub code_provisional: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub starts_on: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub ends_on: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub closed_at: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub default_room_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub default_team_id: Option<String>,
    pub created_at: String,
    pub updated_at: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub next_number: Option<u64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub counts: Option<Counts>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub viewer: Option<ProjectRights>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub tickets_preview: Option<Vec<Preview>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub coordinator_space_agent_id: Option<String>,
}

use super::Assignee;
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Stage {
    pub key: String,
    pub title: String,
    pub kind: String,
    pub round: u64,
    pub status: String,
    pub entered_at: String,
    pub self_checked: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StageLine {
    pub key: String,
    pub title: String,
    pub kind: String,
    pub state: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub run_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub verdict: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub skipped_reason: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub self_checked: Option<bool>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Plan {
    pub revision: u64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub planned_at: Option<String>,
    pub order: Vec<String>,
    pub deps: std::collections::BTreeMap<String, Vec<String>>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ChildTicket {
    pub id: String,
    pub key: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub title: Option<String>,
    pub column: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub assignee: Option<Assignee>,
    pub entry: String,
    pub position: u64,
    pub depends_on: Vec<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub closed_at: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub closed_reason: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Assumption {
    pub id: String,
    pub text: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub stage_key: Option<String>,
    pub ticket_key: String,
    pub created_at: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub disputed_at: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Hand {
    pub attention_id: String,
    pub kind: String,
    pub summary: String,
    pub ticket_key: String,
    pub opened_at: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub reminded_at: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ReleaseTarget {
    pub name: String,
    pub purpose: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Release {
    pub deployment: ReleaseTarget,
    pub release_id: String,
    pub commit_sha: String,
    pub status: String,
    pub at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Budget {
    pub used_credits: u64,
    pub cap_credits: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct QueueRights {
    pub can_reorder: bool,
    pub can_create: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Queue {
    pub running: Vec<String>,
    pub waiting: Vec<String>,
    pub revision: u64,
    pub viewer: QueueRights,
}

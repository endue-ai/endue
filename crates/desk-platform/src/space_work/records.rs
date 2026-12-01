//! Public fields Desk consumes. Extra gateway fields are discarded during deserialization.
use super::metrics::*;
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Page {
    pub page: u64,
    pub limit: u64,
    pub total: u64,
    pub has_next_page: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Access {
    pub create: bool,
    pub run: bool,
    pub update: bool,
    pub cancel: bool,
    pub submit: bool,
    pub accept: bool,
    pub audit: bool,
    pub cost: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RunBrief {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub status_reason: Option<String>,
    pub id: String,
    pub status: String,
    pub revision: u64,
    pub cancel_requested: bool,
    pub pause_requested: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub pattern: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Item {
    pub id: String,
    pub space_id: String,
    pub title: String,
    pub display_status: String,
    pub revision: u64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub room_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub latest_run: Option<RunBrief>,
    pub open_attention_count: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Items {
    pub items: Vec<Item>,
    pub pagination: Page,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Task {
    pub id: String,
    pub title: String,
    pub status: String,
    pub attempt_count: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Run {
    pub id: String,
    pub space_id: String,
    pub work_item_id: String,
    pub pattern: String,
    pub status: String,
    pub revision: u64,
    pub tasks: Vec<Task>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Cost {
    pub run_id: String,
    pub state: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub settled_credits: Option<f64>,
    pub active_attempts: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Version {
    pub id: String,
    pub result_id: String,
    pub version_no: u64,
    pub artifact_id: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub base_version_id: Option<String>,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ResultRow {
    pub id: String,
    pub space_id: String,
    pub work_item_id: String,
    pub title: String,
    pub kind: String,
    pub revision: u64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub room_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub latest_version: Option<Version>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub accepted_version_id: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Results {
    pub items: Vec<ResultRow>,
    pub pagination: Page,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ResultDetail {
    pub result: ResultRow,
    pub versions: Vec<Version>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AttentionOption {
    pub key: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub requires_input: Option<bool>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Question {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub question: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AttentionRow {
    pub id: String,
    pub space_id: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub work_item_id: Option<String>,
    pub kind: String,
    pub reason: String,
    pub state: String,
    pub revision: u64,
    pub detail: Question,
    pub options: Vec<AttentionOption>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AttentionList {
    pub items: Vec<AttentionRow>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Totals {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub active_people: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub active_agents: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub reactions: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub median_first_reply_seconds: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub credits_spent: Option<f64>,
    pub runs: u64,
    pub runs_succeeded: u64,
    pub runs_failed: u64,
    pub messages: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Range {
    pub days: u64,
    pub from: String,
    pub to: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Analytics {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub daily: Option<Vec<Daily>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub agents: Option<Vec<AgentMetric>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub rooms: Option<Vec<RoomMetric>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub people: Option<Vec<PersonMetric>>,
    pub range: Range,
    pub totals: Totals,
    pub previous: Totals,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Actor {
    pub kind: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub name: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AuditEntry {
    pub id: String,
    pub at: String,
    pub action: String,
    pub actor: Actor,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Audit {
    pub entries: Vec<AuditEntry>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub next_cursor: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct HistoryCost {
    pub state: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub settled_credits: Option<f64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct HistoryRow {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub reason: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub active_ms: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub tokens: Option<TokensMetric>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub models: Option<Vec<String>>,
    pub id: String,
    pub work_item_id: String,
    pub status: String,
    pub sequence: u64,
    pub created_at: String,
    pub cost: HistoryCost,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct History {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub summary: Option<HistorySummary>,
    pub cost_visible: bool,
    pub runs: Vec<HistoryRow>,
    pub truncated: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Deliverable {
    pub key: String,
    pub kind: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RequestFields {
    pub goal: String,
    pub acceptance_criteria: Vec<String>,
    pub deliverables: Vec<Deliverable>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ItemDetail {
    pub pending_change: bool,
    pub item: Item,
    pub request: RequestFields,
    pub results: Vec<ResultRow>,
    pub attention_items: Vec<AttentionRow>,
}

//! Activity and history metrics visible to the space member.
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Daily {
    pub date: String,
    pub user_messages: u64,
    pub agent_messages: u64,
    pub runs: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AgentMetric {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub name: Option<String>,
    pub messages: u64,
    pub runs: u64,
    pub runs_failed: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RoomMetric {
    pub name: String,
    pub messages: u64,
    pub threads: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PersonMetric {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub name: Option<String>,
    pub messages: u64,
    pub reactions: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TokensMetric {
    pub total: u64,
    pub prompt: u64,
    pub completion: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct HistorySummary {
    pub run_count: u64,
    pub active_ms: u64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub elapsed_ms: Option<u64>,
    pub tokens: TokensMetric,
}

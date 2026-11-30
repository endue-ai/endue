//! The shared space lobby and site wall. Only member-visible fields cross the shell bridge.
use crate::{Platform, Result, http::with_query, spaces::space_path};
use desk_sys::net::Method;
use serde::{Deserialize, Serialize};
use serde_json::json;

#[derive(Debug, Serialize, Deserialize)]
pub struct LobbyAuthor {
    pub kind: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub is_self: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub space_agent_id: Option<String>,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct LobbyModerator {
    pub agent_id: String,
    pub space_agent_id: String,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct LobbyNews {
    pub kind: String,
    pub ticket_key: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub closed_reason: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub hands: Option<LobbyHands>,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct LobbyHands {
    pub key: u64,
    pub money: u64,
    pub approval: u64,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct LobbyProject {
    pub code: String,
    pub name: String,
    pub created: bool,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct LobbyTicket {
    pub key: String,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct LobbyApproval {
    pub permission: String,
    pub recipients: u64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub attention_id: Option<String>,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct LobbyFailure {
    pub step: String,
    pub code: String,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct LobbyKickoff {
    pub status: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub project: Option<LobbyProject>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub ticket: Option<LobbyTicket>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub pending: Option<LobbyApproval>,
    pub assumptions: Vec<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub failure: Option<LobbyFailure>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub note: Option<String>,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct LobbyMessage {
    pub id: String,
    pub space_id: String,
    pub author: LobbyAuthor,
    pub body: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub reply_to: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub reply_state: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub reply_error: Option<String>,
    pub created_at: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub news: Option<LobbyNews>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub kickoff: Option<LobbyKickoff>,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct LobbyPage {
    pub space_id: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub moderator: Option<LobbyModerator>,
    pub items: Vec<LobbyMessage>,
    pub has_more: bool,
    pub unread_count: u64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub last_read_message_id: Option<String>,
    pub can_post: bool,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct LobbyPost {
    pub message: LobbyMessage,
    pub replayed: bool,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct LobbyCursor {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub last_read_message_id: Option<String>,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct WallAuthor {
    pub r#type: String,
    pub name: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub did_host: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub card_verified: Option<bool>,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct WallNote {
    pub number: u64,
    pub author: WallAuthor,
    pub body: String,
    pub created_at: String,
    pub id: String,
    pub status: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub held_reason: Option<String>,
    pub revision: u64,
    pub can_delete: bool,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct WallPage {
    pub items: Vec<WallNote>,
    pub can_write: bool,
    pub can_moderate: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub site_url: Option<String>,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct WallRemoval {
    pub number: u64,
    pub deleted: bool,
}

#[derive(Clone, Copy, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum WallVisibility {
    Visible,
    Hidden,
}

impl Platform {
    pub fn lobby(&self, space: &str, before: Option<&str>) -> Result<LobbyPage> {
        let path = with_query(
            &format!("{}/lobby", space_path(space)),
            &[("before", before.map(str::to_owned))],
        );
        self.read(Method::Get, &path, None, "space lobby")
    }
    pub fn lobby_post(&self, space: &str, body: &str, key: &str) -> Result<LobbyPost> {
        self.read(
            Method::Post,
            &format!("{}/lobby/messages", space_path(space)),
            Some(&json!({"body":body,"client_key":key})),
            "posted lobby message",
        )
    }
    pub fn lobby_read(&self, space: &str, id: &str) -> Result<LobbyCursor> {
        self.read(
            Method::Post,
            &format!("{}/lobby/read", space_path(space)),
            Some(&json!({"message_id":id})),
            "lobby read position",
        )
    }
    pub fn wall(&self, space: &str) -> Result<WallPage> {
        self.read(
            Method::Get,
            &format!("{}/wall", space_path(space)),
            None,
            "space wall",
        )
    }
    pub fn wall_post(&self, space: &str, body: &str) -> Result<WallNote> {
        self.read(
            Method::Post,
            &format!("{}/wall", space_path(space)),
            Some(&json!({"body":body})),
            "posted wall note",
        )
    }
    pub fn wall_moderate(
        &self,
        space: &str,
        number: u64,
        status: WallVisibility,
        revision: u64,
    ) -> Result<WallNote> {
        self.read(
            Method::Patch,
            &format!("{}/wall/{number}", space_path(space)),
            Some(&json!({"status":status,"expected_revision":revision})),
            "moderated wall note",
        )
    }
    pub fn wall_remove(&self, space: &str, number: u64) -> Result<WallRemoval> {
        self.read(
            Method::Delete,
            &format!("{}/wall/{number}", space_path(space)),
            None,
            "removed wall note",
        )
    }
}

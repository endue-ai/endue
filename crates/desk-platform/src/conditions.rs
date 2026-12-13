//! What endue.ai's composer sets on a request (ADR 0730): the model, where the agent works (a
//! computer or Chrome, and which device), what to make, and when the agent asks the person in the
//! conversation (its approval level). The models an agent may use are endue AI's list for it.

use desk_sys::net::Method;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

use crate::chat::{ChatConversation, ChatTurn};
use crate::http::encode;
use crate::run::ChatEvent;
use crate::{Platform, Result};

/// The most models one agent's list keeps.
pub const MAX_MODELS: usize = 100;

/// When the agent asks the person: every time something leaves endue, only when it matters (the
/// default), or never, in this conversation alone.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ApprovalLevel {
    Ask,
    Auto,
    AllowAll,
}

/// Where the agent works on a request.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Environment {
    Workspace,
    Chrome,
}

/// The conditions of one text turn; none set is the agent's own defaults.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Conditions {
    pub model: Option<String>,
    pub environment: Option<Environment>,
    pub device_id: Option<String>,
    /// `document`, `presentation`, `spreadsheet`, `app`, `word` or `pdf`.
    pub output_format: Option<String>,
    /// The media uploaded for the line, by id (`upload_media`, ADR 0740).
    pub attachments: Vec<String>,
    /// The skill command the line names with the / palette (ADR 0752): its advertised tool.
    pub invoked_tool: Option<String>,
}

impl Conditions {
    fn add_to(&self, body: &mut Value) {
        if let Some(model) = &self.model {
            body["model"] = json!(model);
        }
        if let Some(environment) = self.environment {
            body["environment"] = json!(environment);
        }
        if let Some(device) = &self.device_id {
            body["device_id"] = json!(device);
        }
        if let Some(format) = &self.output_format {
            body["output_format"] = json!(format);
        }
        if !self.attachments.is_empty() {
            body["attachments"] = json!(self.attachments);
        }
        if let Some(tool) = &self.invoked_tool {
            body["invoked_tool"] = json!(tool);
        }
    }
}

/// The models an agent may use, its default first among them.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct AgentModels {
    pub models: Vec<String>,
    pub default: Option<String>,
}

#[derive(Debug, Default, Deserialize)]
struct ModelsWire {
    #[serde(default)]
    enabled_models: Value,
    #[serde(default)]
    default_model: Value,
}

/// What the desk reads of a conversation: when it was last read and its approval level.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct ConversationState {
    pub last_read_at: Option<String>,
    pub approval_level: Option<ApprovalLevel>,
}

#[derive(Debug, Default, Deserialize)]
struct LevelWire {
    #[serde(default)]
    approval_level: Value,
}

fn level_of(value: &Value) -> Option<ApprovalLevel> {
    serde_json::from_value(value.clone()).ok()
}

impl Platform {
    /// The models the agent may use (`GET /api/v1/agents/{id}/models`), the default first; a list
    /// the desk cannot read is none.
    pub fn agent_models(&self, agent_id: &str) -> Result<AgentModels> {
        let path = format!("/api/v1/agents/{}/models", encode(agent_id));
        let wire: ModelsWire = self.read(Method::Get, &path, None, "the agent's models")?;
        let mut models: Vec<String> = Vec::new();
        for id in wire
            .enabled_models
            .as_array()
            .map(Vec::as_slice)
            .unwrap_or_default()
        {
            if let Some(id) = id
                .as_str()
                .map(str::trim)
                .filter(|s| !s.is_empty() && s.len() <= 200)
                && !models.iter().any(|m| m == id)
            {
                models.push(id.to_owned());
            }
        }
        models.truncate(MAX_MODELS);
        let default = wire
            .default_model
            .as_str()
            .filter(|d| models.iter().any(|m| m == d))
            .map(str::to_owned)
            .or_else(|| models.first().cloned());
        if let Some(d) = &default {
            models.retain(|m| m != d);
            models.insert(0, d.clone());
        }
        Ok(AgentModels { models, default })
    }

    /// Change when the agent asks the person in the conversation, from its next run; the level as it
    /// now stands.
    pub fn set_approval_level(
        &self,
        conversation_id: &str,
        level: ApprovalLevel,
    ) -> Result<Option<ApprovalLevel>> {
        let path = format!("/api/v1/ai/conversations/{}", encode(conversation_id));
        let wire: LevelWire = self.read(
            Method::Patch,
            &path,
            Some(&json!({ "approval_level": level })),
            "the conversation",
        )?;
        Ok(level_of(&wire.approval_level).or(Some(level)))
    }

    /// Pin or unpin the conversation, as endue.ai's row menu does.
    pub fn pin_conversation(&self, conversation_id: &str, pinned: bool) -> Result<()> {
        let path = format!("/api/v1/ai/conversations/{}", encode(conversation_id));
        self.send(Method::Patch, &path, Some(&json!({ "pinned": pinned })))
    }

    /// Rename the conversation, as endue.ai's `/rename` does (ADR 0752).
    pub fn rename_conversation(&self, conversation_id: &str, title: &str) -> Result<()> {
        let title = title.trim();
        if title.is_empty() || title.chars().count() > 200 {
            let why = "A conversation's name has 1 to 200 characters";
            return Err(crate::PlatformError::new(crate::ErrorKind::Invalid, why));
        }
        let path = format!("/api/v1/ai/conversations/{}", encode(conversation_id));
        self.send(Method::Patch, &path, Some(&json!({ "title": title })))
    }

    /// Put the conversation away (archived) or bring it back (active), as endue.ai's row menu does.
    pub fn archive_conversation(&self, conversation_id: &str, archived: bool) -> Result<()> {
        let path = format!("/api/v1/ai/conversations/{}", encode(conversation_id));
        let status = if archived { "archived" } else { "active" };
        self.send(Method::Patch, &path, Some(&json!({ "status": status })))
    }

    /// Mark the conversation read up to now; when it was read before, and its approval level.
    pub fn read_conversation(&self, conversation_id: &str) -> Result<ConversationState> {
        let path = format!("/api/v1/ai/conversations/{}", encode(conversation_id));
        let before: Value = self.read(Method::Get, &path, None, "the conversation")?;
        self.send(Method::Post, &format!("{path}/read"), Some(&json!({})))?;
        Ok(ConversationState {
            last_read_at: before["last_read_at"].as_str().map(str::to_owned),
            approval_level: level_of(&before["approval_level"]),
        })
    }

    /// A new conversation with the agent, in a topic when given, at an approval level when given.
    pub fn start_conversation(
        &self,
        agent_id: &str,
        topic_id: Option<&str>,
        level: Option<ApprovalLevel>,
    ) -> Result<ChatConversation> {
        let mut body = json!({ "agent_id": agent_id });
        if let Some(topic) = topic_id {
            body["topic_id"] = json!(topic);
        }
        if let Some(level) = level {
            body["approval_level"] = json!(level);
        }
        let what = if topic_id.is_some() {
            "the new thread"
        } else {
            "the new conversation"
        };
        self.read(Method::Post, "/api/v1/ai/conversations", Some(&body), what)
    }

    /// Send one text turn with its conditions and hand each of its run's events to `on`.
    pub fn stream_turn_with(
        &self,
        conversation: &ChatConversation,
        text: &str,
        message_id: &str,
        conditions: &Conditions,
        on: &mut dyn FnMut(ChatEvent),
    ) -> Result<ChatTurn> {
        let mut body = json!({
            "agent_id": conversation.agent_id, "content": text, "stream": true,
            "client_message_id": message_id
        });
        conditions.add_to(&mut body);
        let path = format!("/api/v1/ai/conversations/{}/runs", encode(&conversation.id));
        self.run_stream(Method::Post, &path, Some(&body), on)
    }
}

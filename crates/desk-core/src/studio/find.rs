//! Words found in an agent's conversation, its pinned messages (ADR 0750) and a rewind (ADR 0751),
//! as endue.ai's find bar, pins and Rewind from here use them: every match in reading order with
//! where the words fall in its snippet (`studio.messages.find`), a message pinned or unpinned
//! (`studio.messages.pin`), the conversation's pins, the first pinned first
//! (`studio.messages.pins`), the conversation rewound from a message (`studio.messages.rewind`),
//! and the agent's / palette of skill commands (`studio.skills.commands`, ADR 0752).

use desk_bridge::{
    StudioFoundMessage, StudioFoundSpan, StudioMessageRole, StudioMessagesFindParams,
    StudioMessagesFindResult, StudioMessagesPinParams, StudioMessagesPinResult,
    StudioMessagesPinsParams, StudioMessagesPinsResult, StudioMessagesRewindParams,
    StudioMessagesRewindResult, StudioPinnedMessage, StudioSkillCommand,
    StudioSkillsCommandsParams, StudioSkillsCommandsResult,
};

use super::map::cut;
use super::spaces::id_of;
use crate::core_studio::{failed, invalid};
use crate::handler::{Answer, Core, json};

fn conversation(id: &str) -> Result<String, desk_bridge::BridgeError> {
    id_of(id).ok_or_else(|| invalid("Choose a conversation ID."))
}

fn message(id: &str) -> Result<String, desk_bridge::BridgeError> {
    id_of(id).ok_or_else(|| invalid("Choose a message ID."))
}

impl Core {
    pub(crate) fn studio_messages_find(
        &self,
        caller: &str,
        params: StudioMessagesFindParams,
    ) -> Answer {
        let id = conversation(&params.conversation_id)?;
        let platform = self.platform_for(caller, params.scope)?;
        let found = platform
            .find_in_conversation(&id, &params.query)
            .map_err(failed)?;
        let matches = found
            .items
            .into_iter()
            .filter_map(|m| {
                let snippet = cut(&m.snippet, 2000);
                let length = u32::try_from(snippet.chars().count()).unwrap_or(u32::MAX);
                Some(StudioFoundMessage {
                    message_id: id_of(m.message_id.as_deref()?)?,
                    spans: m
                        .highlights
                        .into_iter()
                        .filter(|(start, end)| start < end && *end <= length)
                        .take(32)
                        .map(|(start, end)| StudioFoundSpan {
                            start: u64::from(start),
                            end: u64::from(end),
                        })
                        .collect(),
                    snippet,
                })
            })
            .take(200)
            .collect();
        json(StudioMessagesFindResult {
            matches,
            truncated: found.truncated,
        })
    }

    pub(crate) fn studio_messages_pin(
        &self,
        caller: &str,
        params: StudioMessagesPinParams,
    ) -> Answer {
        let id = conversation(&params.conversation_id)?;
        let message = message(&params.message_id)?;
        let platform = self.platform_for(caller, params.scope)?;
        let pinned_at = platform
            .pin_message(&id, &message, params.pinned)
            .map_err(failed)?;
        json(StudioMessagesPinResult { pinned_at })
    }

    pub(crate) fn studio_messages_pins(
        &self,
        caller: &str,
        params: StudioMessagesPinsParams,
    ) -> Answer {
        let id = conversation(&params.conversation_id)?;
        let platform = self.platform_for(caller, params.scope)?;
        let pins = platform
            .conversation_pins(&id)
            .map_err(failed)?
            .into_iter()
            .filter_map(|p| {
                Some(StudioPinnedMessage {
                    message_id: id_of(&p.message_id)?,
                    role: match p.role.as_str() {
                        "user" => StudioMessageRole::User,
                        "assistant" => StudioMessageRole::Assistant,
                        _ => return None,
                    },
                    text: cut(&p.content, 600),
                    created_at: Some(p.created_at).filter(|at| !at.is_empty()),
                    pinned_at: Some(p.pinned_at).filter(|at| !at.is_empty())?,
                    removed: p.removed,
                })
            })
            .take(500)
            .collect();
        json(StudioMessagesPinsResult { pins })
    }

    pub(crate) fn studio_messages_rewind(
        &self,
        caller: &str,
        params: StudioMessagesRewindParams,
    ) -> Answer {
        let id = conversation(&params.conversation_id)?;
        let message = message(&params.message_id)?;
        let platform = self.platform_for(caller, params.scope)?;
        let rewound = platform.rewind(&id, &message).map_err(failed)?;
        json(StudioMessagesRewindResult {
            rewound: u64::from(rewound),
        })
    }

    pub(crate) fn studio_skills_commands(
        &self,
        caller: &str,
        params: StudioSkillsCommandsParams,
    ) -> Answer {
        let agent = id_of(&params.agent_id).ok_or_else(|| invalid("Choose an agent ID."))?;
        let platform = self.platform_for(caller, params.scope)?;
        let commands = platform
            .skill_commands(&agent)
            .map_err(failed)?
            .into_iter()
            .filter(|c| c.label.chars().count() >= 2)
            .map(|c| StudioSkillCommand {
                label: cut(&c.label, 200),
                tool: c.tool,
                skill: cut(&c.skill, 200),
                description: c
                    .description
                    .map(|d| cut(&d, 2000))
                    .filter(|d| !d.is_empty()),
                confirms: c.confirms,
            })
            .take(500)
            .collect();
        json(StudioSkillsCommandsResult { commands })
    }
}

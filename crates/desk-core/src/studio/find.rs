//! Words found in an agent's conversation, and its pinned messages (ADR 0750), as endue.ai's find
//! bar and pins read them: every match in reading order with where the words fall in its snippet
//! (`studio.messages.find`), a message pinned or unpinned (`studio.messages.pin`), and the
//! conversation's pins, the first pinned first (`studio.messages.pins`).

use desk_bridge::{
    StudioFoundMessage, StudioFoundSpan, StudioMessageRole, StudioMessagesFindParams,
    StudioMessagesFindResult, StudioMessagesPinParams, StudioMessagesPinResult,
    StudioMessagesPinsParams, StudioMessagesPinsResult, StudioPinnedMessage,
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
}

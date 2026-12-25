//! An endue AI agent's side, as endue.ai's sidebar (ADR 0741): each section's query with endue.ai's
//! filters, a topic made by its name (`studio.topics.create`) and a conversation pinned or put
//! away (`studio.conversations.update`). Only the shell changes them, as the person's own act.

use desk_bridge::{
    StudioConversationsUpdateParams, StudioConversationsUpdateResult, StudioSideSection,
    StudioTopicsCreateParams, StudioTopicsCreateResult,
};
use desk_platform::wire_catalog::ConversationQuery;

use super::side::topic;
use super::spaces::id_of;
use super::thread::shell_only;
use crate::core_studio::{failed, invalid};
use crate::handler::{Answer, Core, json};

/// The query of one section of the side, over what the caller asked.
pub(crate) fn section(
    section: Option<StudioSideSection>,
    query: ConversationQuery,
) -> ConversationQuery {
    let yes = Some(true);
    let from = |source: &str, via: Option<&str>| ConversationQuery {
        source: Some(source.to_owned()),
        via: via.map(str::to_owned),
        ..query.clone()
    };
    match section {
        None => query,
        Some(StudioSideSection::Running) => ConversationQuery {
            running: yes,
            ..query
        },
        Some(StudioSideSection::Pinned) => ConversationQuery {
            pinned: yes,
            ..query
        },
        Some(StudioSideSection::Recent) => ConversationQuery {
            outside_topics: yes,
            without_routines: yes,
            ..query
        },
        Some(StudioSideSection::Archived) => ConversationQuery {
            archived: yes,
            without_routines: yes,
            ..query
        },
        Some(StudioSideSection::Channel) => from("channel", None),
        Some(StudioSideSection::Live) => from("live", None),
        Some(StudioSideSection::Api) => from("api", Some("none")),
        Some(StudioSideSection::Mcp) => from("api", Some("mcp")),
    }
}

impl Core {
    pub(crate) fn studio_topics_create(
        &self,
        caller: &str,
        params: StudioTopicsCreateParams,
    ) -> Answer {
        shell_only(caller)?;
        let agent_id = id_of(&params.agent_id).ok_or_else(|| invalid("Choose an agent ID."))?;
        let name = params.name.trim();
        if name.is_empty() || name.chars().count() > 80 {
            return Err(invalid("Name the topic in 1 to 80 characters."));
        }
        let platform = self.platform_for(caller, params.scope)?;
        let made = platform.create_topic(&agent_id, name).map_err(failed)?;
        let topic = topic(made)
            .ok_or_else(|| invalid("endue AI returned a topic the desk cannot show."))?;
        json(StudioTopicsCreateResult { topic })
    }

    pub(crate) fn studio_conversations_update(
        &self,
        caller: &str,
        params: StudioConversationsUpdateParams,
    ) -> Answer {
        shell_only(caller)?;
        let id =
            id_of(&params.conversation_id).ok_or_else(|| invalid("Choose a conversation ID."))?;
        let platform = self.platform_for(caller, params.scope)?;
        match (params.pinned, params.archived, params.title.as_deref()) {
            (Some(pinned), None, None) => platform.pin_conversation(&id, pinned),
            (None, Some(archived), None) => platform.archive_conversation(&id, archived),
            // endue.ai's /rename (ADR 0752).
            (None, None, Some(title)) => platform.rename_conversation(&id, title),
            _ => {
                return Err(invalid(
                    "Change one thing at a time: pinned, archived or the name.",
                ));
            }
        }
        .map_err(failed)?;
        json(StudioConversationsUpdateResult { updated: true })
    }
}

//! An agent's documents in its window's Studio inspector (ADR 0746), as endue.ai's Documents panel
//! reads and changes them: the first collection's documents (`studio.knowledge.list`), a text
//! document added (`.add`, the collection made when there is none) or saved as a new version
//! (`.save`), one used in answers or not, archived or restored (`.update`) or deleted (`.remove`),
//! and one version's text (`.read`). Only the shell reads a document's text or changes one.

use desk_bridge::{
    ErrorCode, StudioDocument, StudioDocumentState, StudioKnowledgeAddParams,
    StudioKnowledgeAddResult, StudioKnowledgeListParams, StudioKnowledgeListResult,
    StudioKnowledgeReadParams, StudioKnowledgeReadResult, StudioKnowledgeRemoveParams,
    StudioKnowledgeRemoveResult, StudioKnowledgeSaveParams, StudioKnowledgeSaveResult,
    StudioKnowledgeUpdateParams, StudioKnowledgeUpdateResult,
};
use desk_platform::{KnowledgeChange, KnowledgeDocument};

use super::spaces::id_of;
use super::thread::shell_only;
use crate::core_studio::{failed, invalid};
use crate::handler::{Answer, Core, error, json};

/// The collection made for an agent with none, as endue.ai names it.
const FIRST_COLLECTION: &str = "My documents";

/// An idempotency key for one act of the person's.
fn act_key() -> Result<String, desk_bridge::BridgeError> {
    use std::fmt::Write;

    let mut bytes = [0u8; 16];
    getrandom::fill(&mut bytes).map_err(|_| {
        error(
            ErrorCode::IoError,
            "Could not make a key for this change.".to_owned(),
        )
    })?;
    let mut key = String::from("desk_");
    for byte in bytes {
        let _ = write!(key, "{byte:02x}");
    }
    Ok(key)
}

/// How a document stands, as endue.ai shows it: the searched version against the latest.
fn state(d: &KnowledgeDocument) -> StudioDocumentState {
    if d.archived_at.is_some() {
        return StudioDocumentState::Archived;
    }
    if !d.enabled {
        return StudioDocumentState::Excluded;
    }
    let failed = d.status == "failed";
    match d.searchable_version_id.as_deref() {
        None | Some("") if failed => StudioDocumentState::Failed,
        None | Some("") => StudioDocumentState::Processing,
        searched if searched == d.latest_version_id.as_deref() => StudioDocumentState::Searchable,
        _ if failed => StudioDocumentState::Stale,
        _ => StudioDocumentState::Updating,
    }
}

pub(crate) fn document(d: KnowledgeDocument) -> StudioDocument {
    StudioDocument {
        state: state(&d),
        archived: d.archived_at.is_some(),
        enabled: d.enabled,
        version: d.row_version,
        version_no: d.latest_version_no,
        searchable_no: d.searchable_version_no,
        latest_version_id: d.latest_version_id.filter(|v| id_of(v).is_some()),
        updated_at: d.updated_at,
        title: d.title,
        id: d.knowledge_document_id,
    }
}

fn ids(agent: &str, document: &str) -> Result<(String, String), desk_bridge::BridgeError> {
    let agent = id_of(agent).ok_or_else(|| invalid("Choose an agent ID."))?;
    let document = id_of(document).ok_or_else(|| invalid("Choose a document."))?;
    Ok((agent, document))
}

impl Core {
    pub(crate) fn studio_knowledge_list(
        &self,
        caller: &str,
        params: StudioKnowledgeListParams,
    ) -> Answer {
        shell_only(caller)?;
        let agent = id_of(&params.agent_id).ok_or_else(|| invalid("Choose an agent ID."))?;
        let platform = self.platform_for(caller, params.scope)?;
        let collections = platform.knowledge_collections(&agent).map_err(failed)?;
        let Some(first) = collections.into_iter().next() else {
            return json(StudioKnowledgeListResult {
                documents: Vec::new(),
            });
        };
        let mut documents: Vec<StudioDocument> = platform
            .knowledge_documents(&agent, &first.knowledge_collection_id)
            .map_err(failed)?
            .into_iter()
            .filter(|d| id_of(&d.knowledge_document_id).is_some())
            .map(document)
            .collect();
        documents.sort_by(|a, b| b.updated_at.cmp(&a.updated_at));
        json(StudioKnowledgeListResult { documents })
    }

    pub(crate) fn studio_knowledge_add(
        &self,
        caller: &str,
        params: StudioKnowledgeAddParams,
    ) -> Answer {
        shell_only(caller)?;
        let agent = id_of(&params.agent_id).ok_or_else(|| invalid("Choose an agent ID."))?;
        let key = act_key()?;
        let platform = self.platform_for(caller, params.scope)?;
        let collection = match platform
            .knowledge_collections(&agent)
            .map_err(failed)?
            .into_iter()
            .next()
        {
            Some(first) => first,
            None => platform
                .create_knowledge_collection(&agent, FIRST_COLLECTION)
                .map_err(failed)?,
        };
        platform
            .add_knowledge_text(
                &agent,
                &collection.knowledge_collection_id,
                &params.title,
                &params.content,
                &key,
            )
            .map_err(failed)?;
        json(StudioKnowledgeAddResult { added: true })
    }

    pub(crate) fn studio_knowledge_save(
        &self,
        caller: &str,
        params: StudioKnowledgeSaveParams,
    ) -> Answer {
        shell_only(caller)?;
        let (agent, doc) = ids(&params.agent_id, &params.document_id)?;
        let key = act_key()?;
        let platform = self.platform_for(caller, params.scope)?;
        platform
            .replace_knowledge_text(
                &agent,
                &doc,
                &params.title,
                &params.content,
                params.version,
                &key,
            )
            .map_err(failed)?;
        json(StudioKnowledgeSaveResult { saved: true })
    }

    pub(crate) fn studio_knowledge_update(
        &self,
        caller: &str,
        params: StudioKnowledgeUpdateParams,
    ) -> Answer {
        shell_only(caller)?;
        let (agent, doc) = ids(&params.agent_id, &params.document_id)?;
        let change = match (params.enabled, params.archived) {
            (Some(on), None) => KnowledgeChange::Enabled(on),
            (None, Some(away)) => KnowledgeChange::Archived(away),
            _ => return Err(invalid("Change one thing at a time: enabled or archived.")),
        };
        let platform = self.platform_for(caller, params.scope)?;
        let changed = platform
            .change_knowledge(&agent, &doc, change, params.version)
            .map_err(failed)?;
        json(StudioKnowledgeUpdateResult {
            document: document(changed),
        })
    }

    pub(crate) fn studio_knowledge_remove(
        &self,
        caller: &str,
        params: StudioKnowledgeRemoveParams,
    ) -> Answer {
        shell_only(caller)?;
        let (agent, doc) = ids(&params.agent_id, &params.document_id)?;
        let platform = self.platform_for(caller, params.scope)?;
        platform
            .delete_knowledge(&agent, &doc, params.version)
            .map_err(failed)?;
        json(StudioKnowledgeRemoveResult { removed: true })
    }

    pub(crate) fn studio_knowledge_read(
        &self,
        caller: &str,
        params: StudioKnowledgeReadParams,
    ) -> Answer {
        shell_only(caller)?;
        let (agent, doc) = ids(&params.agent_id, &params.document_id)?;
        let version = id_of(&params.version_id).ok_or_else(|| invalid("Choose a version."))?;
        let platform = self.platform_for(caller, params.scope)?;
        let read = platform
            .knowledge_version(&agent, &doc, &version)
            .map_err(failed)?;
        json(StudioKnowledgeReadResult {
            title: read.title,
            content: read.content,
            version_no: read.version_no,
        })
    }
}

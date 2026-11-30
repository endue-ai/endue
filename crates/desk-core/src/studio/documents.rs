use super::spaces::id_of;
use crate::{
    core_studio::{failed, invalid, words},
    handler::{Answer, Core, error, json},
};
use desk_bridge::{
    BridgeError, ErrorCode, StudioDocumentItemParams as Item, StudioDocumentPolicy,
    StudioDocumentStatus, StudioDocumentVisibility, StudioDocumentsCreateParams,
    StudioDocumentsEditParams, StudioDocumentsListParams, StudioDocumentsRestoreRevisionParams,
    StudioDocumentsRevisionParams, StudioDocumentsSettingsParams, StudioManagePermission,
};
use desk_platform::{
    Platform,
    wire_documents::{
        DocumentEdit, DocumentQuery, DocumentSettings, DocumentStatus, NewDocument, PostPolicy,
        Visibility,
    },
};
use std::sync::Arc;

impl Core {
    fn document_platform(
        &self,
        caller: &str,
        scope: StudioManagePermission,
        space: &str,
        id: Option<&str>,
    ) -> Result<Arc<Platform>, BridgeError> {
        if caller != "desk" {
            return Err(error(
                ErrorCode::PermissionDenied,
                "Only the signed-in Desk shell can open private space documents.".to_owned(),
            ));
        }
        if id_of(space).is_none() || id.is_some_and(|id| id_of(id).is_none()) {
            return Err(invalid("Choose a valid space and document."));
        }
        self.platform_for(caller, scope)
    }
    pub(crate) fn documents_list(&self, caller: &str, p: StudioDocumentsListParams) -> Answer {
        let api = self.document_platform(caller, p.scope, &p.space_id, None)?;
        if p.q.as_ref().is_some_and(|q| q.chars().count() > 200)
            || p.limit.is_some_and(|n| !(1..=100).contains(&n))
        {
            return Err(invalid(
                "The search or page size is outside the document limits.",
            ));
        }
        let q = DocumentQuery {
            q: p.q,
            status: p.status.map(|s| match s {
                StudioDocumentStatus::Active => DocumentStatus::Active,
                StudioDocumentStatus::Archived => DocumentStatus::Archived,
            }),
            limit: p.limit.map(|n| n as u32),
            offset: p.offset,
        };
        json(api.documents(&p.space_id, &q).map_err(failed)?)
    }
    pub(crate) fn documents_get(&self, caller: &str, p: Item) -> Answer {
        let api = self.document_platform(caller, p.scope, &p.space_id, Some(&p.document_id))?;
        json(api.document(&p.space_id, &p.document_id).map_err(failed)?)
    }
    pub(crate) fn documents_create(&self, caller: &str, p: StudioDocumentsCreateParams) -> Answer {
        let api = self.document_platform(caller, p.scope, &p.space_id, None)?;
        let new = NewDocument {
            title: words(&p.title, "title", 120)?,
            body: body(p.body)?,
            icon: p.icon,
            settings: settings(p.visibility, p.post_policy, p.people)?,
        };
        json(api.create_document(&p.space_id, &new).map_err(failed)?)
    }
    pub(crate) fn documents_edit(&self, caller: &str, p: StudioDocumentsEditParams) -> Answer {
        let api = self.document_platform(caller, p.scope, &p.space_id, Some(&p.document_id))?;
        if p.base_revision == 0 || (p.clear_icon == Some(true) && p.icon.is_some()) {
            return Err(invalid("Choose the revision and one icon change."));
        }
        let icon = if p.clear_icon == Some(true) {
            Some(None)
        } else {
            p.icon.map(Some)
        };
        let edit = DocumentEdit {
            title: p
                .title
                .as_deref()
                .map(|s| words(s, "title", 120))
                .transpose()?,
            body: body(p.body)?,
            icon,
            base_revision: p.base_revision,
        };
        json(
            api.edit_document(&p.space_id, &p.document_id, &edit)
                .map_err(failed)?,
        )
    }
    pub(crate) fn documents_settings(
        &self,
        caller: &str,
        p: StudioDocumentsSettingsParams,
    ) -> Answer {
        let api = self.document_platform(caller, p.scope, &p.space_id, Some(&p.document_id))?;
        json(
            api.document_settings(
                &p.space_id,
                &p.document_id,
                &settings(p.visibility, p.post_policy, p.people)?,
            )
            .map_err(failed)?,
        )
    }
    pub(crate) fn documents_history(&self, caller: &str, p: Item) -> Answer {
        let api = self.document_platform(caller, p.scope, &p.space_id, Some(&p.document_id))?;
        json(
            api.document_history(&p.space_id, &p.document_id)
                .map_err(failed)?,
        )
    }
    pub(crate) fn documents_revision(
        &self,
        caller: &str,
        p: StudioDocumentsRevisionParams,
    ) -> Answer {
        let api = self.document_platform(caller, p.scope, &p.space_id, Some(&p.document_id))?;
        if p.revision == 0 {
            return Err(invalid("Choose a positive revision."));
        }
        json(
            api.document_revision(&p.space_id, &p.document_id, p.revision)
                .map_err(failed)?,
        )
    }
    pub(crate) fn documents_restore_revision(
        &self,
        caller: &str,
        p: StudioDocumentsRestoreRevisionParams,
    ) -> Answer {
        let api = self.document_platform(caller, p.scope, &p.space_id, Some(&p.document_id))?;
        if p.revision == 0 || p.base_revision == 0 {
            return Err(invalid("Choose the reviewed revisions."));
        }
        json(
            api.restore_document_revision(&p.space_id, &p.document_id, p.revision, p.base_revision)
                .map_err(failed)?,
        )
    }
    pub(crate) fn documents_archive(&self, caller: &str, p: Item) -> Answer {
        let api = self.document_platform(caller, p.scope, &p.space_id, Some(&p.document_id))?;
        json(
            api.archive_document(&p.space_id, &p.document_id)
                .map_err(failed)?,
        )
    }
    pub(crate) fn documents_restore(&self, caller: &str, p: Item) -> Answer {
        let api = self.document_platform(caller, p.scope, &p.space_id, Some(&p.document_id))?;
        json(
            api.restore_document(&p.space_id, &p.document_id)
                .map_err(failed)?,
        )
    }
    pub(crate) fn documents_remove(&self, caller: &str, p: Item) -> Answer {
        let api = self.document_platform(caller, p.scope, &p.space_id, Some(&p.document_id))?;
        api.remove_document(&p.space_id, &p.document_id)
            .map_err(failed)?;
        json(desk_bridge::StudioDocumentsRemoveResult { removed: true })
    }
}

fn body(body: Option<String>) -> Result<Option<String>, BridgeError> {
    if body.as_ref().is_some_and(|s| s.chars().count() > 200_000) {
        return Err(invalid("Document content exceeds 200000 characters."));
    }
    Ok(body)
}
fn settings(
    vis: Option<StudioDocumentVisibility>,
    policy: Option<StudioDocumentPolicy>,
    people: Option<Vec<String>>,
) -> Result<DocumentSettings, BridgeError> {
    if people
        .as_ref()
        .is_some_and(|p| p.len() > 50 || p.iter().any(|s| id_of(s).is_none()))
    {
        return Err(invalid("Choose up to 50 people with valid account IDs."));
    }
    Ok(DocumentSettings {
        visibility: vis.map(|v| match v {
            StudioDocumentVisibility::Public => Visibility::Public,
            StudioDocumentVisibility::Private => Visibility::Private,
        }),
        post_policy: policy.map(|p| match p {
            StudioDocumentPolicy::Managers => PostPolicy::Managers,
            StudioDocumentPolicy::Members => PostPolicy::Members,
        }),
        people,
    })
}

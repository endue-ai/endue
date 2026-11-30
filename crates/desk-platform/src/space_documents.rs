//! Read and edit documents using the account and session of the existing platform client.
use crate::Platform;
use crate::error::Result;
use crate::http::{encode, with_query};
use crate::spaces::space_path;
use crate::wire_documents::*;
use desk_sys::net::Method;
use serde_json::json;

fn collection(space: &str) -> String {
    format!("{}/documents", space_path(space))
}
fn item(space: &str, id: &str) -> String {
    format!("{}/{}", collection(space), encode(id))
}

impl Platform {
    /// Read people who can be granted document access. Only an unknown route tries the older API.
    pub fn document_people(&self, space: &str) -> Result<Vec<DocumentPerson>> {
        #[derive(serde::Deserialize)]
        struct Roster {
            people: Vec<DocumentPerson>,
        }
        #[derive(serde::Deserialize)]
        struct Membership {
            members: Vec<DocumentPerson>,
        }
        let root = space_path(space);
        match self.read::<Roster>(
            Method::Get,
            &format!("{root}/members"),
            None,
            "space members",
        ) {
            Ok(roster) => Ok(roster.people),
            Err(e) if e.status == Some(404) => self
                .read::<Membership>(
                    Method::Get,
                    &format!("{root}/membership"),
                    None,
                    "space membership",
                )
                .map(|roster| roster.members),
            Err(e) => Err(e),
        }
    }

    pub fn documents(&self, space: &str, query: &DocumentQuery) -> Result<DocumentPage> {
        let status = query.status.map(|s| {
            match s {
                DocumentStatus::Active => "active",
                DocumentStatus::Archived => "archived",
            }
            .to_owned()
        });
        let path = with_query(
            &collection(space),
            &[
                ("q", query.q.clone()),
                ("status", status),
                ("limit", query.limit.map(|v| v.to_string())),
                ("offset", query.offset.map(|v| v.to_string())),
            ],
        );
        self.read(Method::Get, &path, None, "document list")
    }

    pub fn document(&self, space: &str, id: &str) -> Result<SpaceDocument> {
        self.read(Method::Get, &item(space, id), None, "document")
    }
    pub fn create_document(&self, space: &str, new: &NewDocument) -> Result<SpaceDocument> {
        self.read(
            Method::Post,
            &collection(space),
            Some(&json!(new)),
            "created document",
        )
    }
    pub fn edit_document(
        &self,
        space: &str,
        id: &str,
        edit: &DocumentEdit,
    ) -> Result<SpaceDocument> {
        self.read(
            Method::Patch,
            &item(space, id),
            Some(&json!(edit)),
            "edited document",
        )
    }
    pub fn document_settings(
        &self,
        space: &str,
        id: &str,
        settings: &DocumentSettings,
    ) -> Result<SpaceDocument> {
        self.read(
            Method::Patch,
            &format!("{}/settings", item(space, id)),
            Some(&json!(settings)),
            "document access settings",
        )
    }
    pub fn document_history(&self, space: &str, id: &str) -> Result<DocumentHistory> {
        self.read(
            Method::Get,
            &format!("{}/revisions", item(space, id)),
            None,
            "document history",
        )
    }
    pub fn document_revision(&self, space: &str, id: &str, revision: u64) -> Result<RevisionBody> {
        self.read(
            Method::Get,
            &format!("{}/revisions/{revision}", item(space, id)),
            None,
            "document revision",
        )
    }
    pub fn restore_document_revision(
        &self,
        space: &str,
        id: &str,
        revision: u64,
        base_revision: u64,
    ) -> Result<SpaceDocument> {
        self.read(
            Method::Post,
            &format!("{}/revisions/{revision}/restore", item(space, id)),
            Some(&json!({"base_revision":base_revision})),
            "restored document revision",
        )
    }
    pub fn archive_document(&self, space: &str, id: &str) -> Result<SpaceDocument> {
        self.read(
            Method::Post,
            &format!("{}/archive", item(space, id)),
            Some(&json!({})),
            "archived document",
        )
    }
    pub fn restore_document(&self, space: &str, id: &str) -> Result<SpaceDocument> {
        self.read(
            Method::Post,
            &format!("{}/restore", item(space, id)),
            Some(&json!({})),
            "restored document",
        )
    }
    pub fn remove_document(&self, space: &str, id: &str) -> Result<()> {
        self.read(Method::Delete, &item(space, id), None, "removed document")
    }
}

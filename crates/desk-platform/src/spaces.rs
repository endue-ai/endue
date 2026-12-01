//! Create a workspace and read the spaces the person can open, their summaries, overview and rooms.

use desk_sys::net::Method;

use crate::Platform;
use crate::error::Result;
use crate::http::{encode, with_query};
use crate::wire_spaces::{Room, Space, SpaceOverview};

/// The path of one space.
pub(crate) fn space_path(id: &str) -> String {
    format!("/api/v1/spaces/{}", encode(id))
}

impl Platform {
    /// Create the workspace and its initial membership in one gateway transaction.
    pub fn create_space(
        &self,
        name: &str,
        goal: Option<&str>,
        front: &str,
        participants: &[String],
    ) -> Result<Space> {
        let mut body = serde_json::json!({
            "type": "workspace", "name": name, "front_agent_id": front
        });
        if let Some(goal) = goal {
            body["goal"] = goal.into();
        }
        if !participants.is_empty() {
            body["participant_agent_ids"] = serde_json::json!(participants);
        }
        self.read(Method::Post, "/api/v1/spaces", Some(&body), "new space")
    }

    /// Every space the person can open, with its summary: the active ones, or the archived ones.
    pub fn spaces(&self, archived: bool) -> Result<Vec<Space>> {
        let status = archived.then(|| "archived".to_owned());
        let path = with_query(
            "/api/v1/spaces",
            &[("include", Some("summary".to_owned())), ("status", status)],
        );
        self.read(Method::Get, &path, None, "space list")
    }

    /// Update only the name and goal against the revision the person reviewed.
    pub fn update_space(&self, id: &str, revision: u64, name: &str, goal: &str) -> Result<Space> {
        let body = serde_json::json!({"expected_revision":revision, "name":name, "goal":goal});
        self.read(Method::Patch, &space_path(id), Some(&body), "updated space")
    }

    /// The gateway checks access and refuses to archive while a run is active.
    pub fn set_space_archived(&self, id: &str, archived: bool) -> Result<Space> {
        let action = if archived { "archive" } else { "unarchive" };
        self.read(
            Method::Post,
            &format!("{}/{action}", space_path(id)),
            None,
            "space status",
        )
    }

    pub fn space(&self, id: &str) -> Result<Space> {
        self.read(Method::Get, &space_path(id), None, "space")
    }

    /// The space's counts, the agents taking part, the work going on and the newest results.
    pub fn space_overview(&self, id: &str) -> Result<SpaceOverview> {
        let path = format!("{}/overview", space_path(id));
        self.read(Method::Get, &path, None, "space overview")
    }

    /// The space's rooms that are not archived.
    pub fn space_rooms(&self, id: &str) -> Result<Vec<Room>> {
        let path = format!("{}/rooms", space_path(id));
        self.read(Method::Get, &path, None, "room list")
    }
}

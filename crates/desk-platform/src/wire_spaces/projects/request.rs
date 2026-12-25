use super::Assignee;
use serde::Serialize;

#[derive(Debug, Clone, Default, Serialize)]
pub struct RoomMember {
    pub space_agent_id: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub role_label: Option<String>,
}

#[derive(Debug, Clone, Default, Serialize)]
pub struct NewRoom {
    pub create: bool,
    pub members: Vec<RoomMember>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub visibility: Option<String>,
}

#[derive(Debug, Clone, Default, Serialize)]
pub struct CreateProject {
    pub name: String,
    pub code: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub description: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub status: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub starts_on: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub ends_on: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub room: Option<NewRoom>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub default_room_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub default_team_id: Option<String>,
}

#[derive(Debug, Clone, Default, Serialize)]
pub struct EditProject {
    pub expected_revision: u64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub name: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub description: Option<Option<String>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub starts_on: Option<Option<String>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub ends_on: Option<Option<String>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub default_room_id: Option<Option<String>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub status: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub code: Option<String>,
}

#[derive(Debug, Clone, Default, Serialize)]
pub struct CreateTicket {
    pub client_request_id: String,
    pub title: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub description: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub room_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub assignee: Option<Assignee>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub start: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub follows: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub workflow: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub acceptance: Option<Vec<String>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub parent: Option<String>,
}

#[derive(Debug, Clone, Default, Serialize)]
pub struct EditPlan {
    pub expected_plan_revision: u64,
    pub order: Vec<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub deps: Option<std::collections::BTreeMap<String, Vec<String>>>,
}

#[derive(Debug, Clone, Copy, Default)]
pub enum TicketState {
    #[default]
    Open,
    Closed,
}
#[derive(Debug, Clone, Copy)]
pub enum TicketKind {
    Ticket,
    Thread,
    Child,
}
#[derive(Debug, Default)]
pub struct TicketQuery {
    pub state: TicketState,
    pub kind: Option<TicketKind>,
    pub cursor: Option<String>,
    pub limit: Option<u32>,
}
#[derive(Clone, Copy)]
pub enum EventFilter<'a> {
    Ticket(&'a str),
    Project(&'a str),
}

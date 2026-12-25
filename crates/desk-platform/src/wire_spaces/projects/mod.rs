//! Human-facing project and ticket resources of the space gateway. Reads tolerate new fields.
use serde::{Deserialize, Serialize};

mod client;
mod events;
mod project;
mod request;
mod ticket;
mod tickets_client;
mod workflow;

pub use client::ProjectList;
pub use events::*;
pub use project::*;
pub use request::*;
pub use ticket::*;
pub use tickets_client::{EventPage, Ticket, TicketPage};
pub use workflow::*;

#[derive(Debug, Clone, Copy, Deserialize, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum AssigneeKind {
    Team,
    Agent,
    Member,
}
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Assignee {
    pub kind: AssigneeKind,
    pub id: String,
}

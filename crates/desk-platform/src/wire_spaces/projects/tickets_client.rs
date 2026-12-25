use super::{
    client::{project_path, space_root, valid_code},
    *,
};
use crate::{
    ErrorKind, Platform, PlatformError, Result,
    http::{encode, with_query},
};
use desk_sys::net::Method;
use serde::{Deserialize, Serialize, de};
use serde_json::{Value, json};

fn ticket_path(space: &str, key: &str) -> Result<String> {
    let valid = key.split_once('-').is_some_and(|(code, n)| {
        valid_code(code)
            && (1..=9).contains(&n.len())
            && !n.starts_with('0')
            && n.bytes().all(|b| b.is_ascii_digit())
    });
    if !valid {
        return Err(PlatformError::new(
            ErrorKind::Invalid,
            "Choose a valid ticket key.",
        ));
    }
    Ok(format!("{}/tickets/{}", space_root(space)?, encode(key)))
}
#[derive(Debug, Serialize)]
pub struct Ticket {
    pub summary: TicketSummary,
    pub content: Option<TicketContent>,
}
impl<'de> Deserialize<'de> for Ticket {
    fn deserialize<D: serde::Deserializer<'de>>(d: D) -> std::result::Result<Self, D::Error> {
        let value = Value::deserialize(d)?;
        let summary = serde_json::from_value(value.clone()).map_err(de::Error::custom)?;
        let restricted = ["redacted", "restricted"]
            .iter()
            .any(|k| value.get(*k) == Some(&Value::Bool(true)));
        let content = if restricted {
            None
        } else {
            Some(serde_json::from_value(value).map_err(de::Error::custom)?)
        };
        Ok(Self { summary, content })
    }
}
#[derive(Debug, Serialize)]
pub struct TicketPage {
    pub items: Vec<Ticket>,
    pub next_cursor: Option<String>,
}
#[derive(Deserialize)]
#[serde(untagged)]
enum TicketCollection {
    List(Vec<Ticket>),
    Page {
        #[serde(alias = "tickets")]
        items: Vec<Ticket>,
        next_cursor: Option<String>,
        #[serde(default)]
        has_more: bool,
    },
}
#[derive(Deserialize)]
#[serde(untagged)]
enum CreatedTicket {
    Wrapped { ticket: Box<Ticket> },
    Direct(Box<Ticket>),
}

impl Platform {
    pub fn project_tickets(&self, space: &str, code: &str, q: &TicketQuery) -> Result<TicketPage> {
        let state = match q.state {
            TicketState::Open => "open",
            TicketState::Closed => "closed",
        };
        let kind = q.kind.map(|k| {
            match k {
                TicketKind::Ticket => "ticket",
                TicketKind::Child => "child",
                TicketKind::Thread => "thread",
            }
            .to_owned()
        });
        let path = with_query(
            &format!("{}/tickets", project_path(space, code)?),
            &[
                ("state", Some(state.into())),
                ("kind", kind),
                ("cursor", q.cursor.clone()),
                ("limit", q.limit.map(|v| v.to_string())),
            ],
        );
        let rows = self.read(Method::Get, &path, None, "project tickets")?;
        let (items, cursor, has_more) = match rows {
            TicketCollection::List(items) => (items, None, false),
            TicketCollection::Page {
                items,
                next_cursor,
                has_more,
            } => (items, next_cursor, has_more),
        };
        let next_cursor = cursor.filter(|s| !s.is_empty()).or_else(|| {
            items
                .last()
                .filter(|_| has_more)
                .map(|row| row.summary.id.clone())
        });
        Ok(TicketPage { items, next_cursor })
    }
    pub fn space_ticket(&self, space: &str, key: &str) -> Result<Ticket> {
        self.read(Method::Get, &ticket_path(space, key)?, None, "space ticket")
    }
    pub fn create_project_ticket(
        &self,
        space: &str,
        code: &str,
        new: &CreateTicket,
    ) -> Result<Ticket> {
        let reply = self.read(
            Method::Post,
            &format!("{}/tickets", project_path(space, code)?),
            Some(&json!(new)),
            "created ticket",
        )?;
        Ok(match reply {
            CreatedTicket::Direct(ticket) | CreatedTicket::Wrapped { ticket } => *ticket,
        })
    }
    pub fn start_space_ticket(&self, space: &str, key: &str, revision: u64) -> Result<()> {
        self.send(
            Method::Post,
            &format!("{}/start", ticket_path(space, key)?),
            Some(&json!({"expected_revision":revision})),
        )
    }
    pub fn close_space_ticket(&self, space: &str, key: &str, revision: u64) -> Result<()> {
        self.send(
            Method::Post,
            &format!("{}/close", ticket_path(space, key)?),
            Some(&json!({"expected_revision":revision})),
        )
    }
    pub fn assign_space_ticket(
        &self,
        space: &str,
        key: &str,
        revision: u64,
        assignee: Option<&Assignee>,
    ) -> Result<()> {
        self.send(
            Method::Put,
            &format!("{}/assignee", ticket_path(space, key)?),
            Some(&json!({"expected_revision":revision,"assignee":assignee})),
        )
    }
    pub fn project_queue(&self, space: &str, code: &str) -> Result<Queue> {
        self.read(
            Method::Get,
            &format!("{}/queue", project_path(space, code)?),
            None,
            "project queue",
        )
    }
    pub fn set_project_queue(
        &self,
        space: &str,
        code: &str,
        revision: u64,
        waiting: &[String],
    ) -> Result<Queue> {
        self.read(
            Method::Put,
            &format!("{}/queue", project_path(space, code)?),
            Some(&json!({"expected_revision":revision,"waiting":waiting})),
            "updated project queue",
        )
    }
    pub fn set_ticket_plan(&self, space: &str, key: &str, plan: &EditPlan) -> Result<Ticket> {
        self.read(
            Method::Put,
            &format!("{}/plan", ticket_path(space, key)?),
            Some(&json!(plan)),
            "ticket plan",
        )
    }
    pub fn dispute_ticket_assumption(&self, space: &str, key: &str, id: &str) -> Result<Ticket> {
        self.read(
            Method::Post,
            &format!("{}/assumptions/dispute", ticket_path(space, key)?),
            Some(&json!({"assumption_id":id})),
            "disputed ticket assumption",
        )
    }
}

#[derive(Debug, Serialize)]
pub struct EventPage {
    pub events: Vec<Event>,
    pub next_cursor: String,
    pub has_more: bool,
}
#[derive(Deserialize)]
struct EventStream {
    events: Vec<Value>,
    next_cursor: Option<String>,
    #[serde(default)]
    has_more: bool,
}
impl Platform {
    pub fn ticket_events(
        &self,
        space: &str,
        filter: EventFilter<'_>,
        after: Option<&str>,
        limit: Option<u32>,
    ) -> Result<EventPage> {
        let (k, id) = match filter {
            EventFilter::Ticket(key) => ("ticket", key),
            EventFilter::Project(code) => ("project", code),
        };
        let path = with_query(
            &format!("{}/events", space_root(space)?),
            &[
                (k, Some(id.into())),
                ("after", after.map(str::to_owned)),
                ("limit", limit.map(|n| n.to_string())),
            ],
        );
        let page: EventStream = self.read(Method::Get, &path, None, "ticket events")?;
        let events = page
            .events
            .into_iter()
            .filter(|row| {
                row.get("ticket_event").is_some_and(|x| !x.is_null())
                    && row.get("event_id").is_some_and(Value::is_string)
            })
            .map(serde_json::from_value)
            .collect::<std::result::Result<_, _>>()
            .map_err(|e| PlatformError::unexpected("ticket event", e))?;
        Ok(EventPage {
            events,
            next_cursor: page
                .next_cursor
                .filter(|s| !s.is_empty())
                .unwrap_or_else(|| after.unwrap_or("s0").into()),
            has_more: page.has_more,
        })
    }
}

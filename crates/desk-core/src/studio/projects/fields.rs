use super::super::spaces::id_of;
use crate::core_studio::{invalid, words};
use desk_bridge::{
    BridgeError, StudioProjectAssignee, StudioProjectAssigneeKind, StudioProjectCreateProject,
    StudioProjectCreateTicket, StudioProjectEditProject,
};
use desk_platform::wire_spaces::projects as wire;

fn length(s: &Option<String>, n: usize) -> Result<(), BridgeError> {
    if s.as_ref().is_some_and(|s| s.chars().count() > n) {
        return Err(invalid("The description is too long."));
    }
    Ok(())
}
pub(super) fn assignee(a: StudioProjectAssignee) -> wire::Assignee {
    wire::Assignee {
        kind: match a.kind {
            StudioProjectAssigneeKind::Member => wire::AssigneeKind::Member,
            StudioProjectAssigneeKind::Agent => wire::AssigneeKind::Agent,
            StudioProjectAssigneeKind::Team => wire::AssigneeKind::Team,
        },
        id: a.id,
    }
}
pub(super) fn create(d: StudioProjectCreateProject) -> Result<wire::CreateProject, BridgeError> {
    length(&d.description, 2000)?;
    if !(2..=6).contains(&d.code.len())
        || !d.code.as_bytes()[0].is_ascii_uppercase()
        || !d
            .code
            .bytes()
            .all(|b| b.is_ascii_uppercase() || b.is_ascii_digit())
    {
        return Err(invalid(
            "Choose a project code of two to six uppercase letters or digits, starting with a letter.",
        ));
    }
    if d.room
        .as_ref()
        .is_some_and(|r| !r.create || r.members.len() < 2)
    {
        return Err(invalid("Select at least two agents for the new room."));
    }
    Ok(wire::CreateProject {
        name: words(&d.name, "project name", 80)?,
        code: d.code,
        description: d.description,
        status: d.status,
        starts_on: d.starts_on,
        ends_on: d.ends_on,
        default_room_id: d.default_room_id,
        default_team_id: d.default_team_id,
        room: d.room.map(|r| wire::NewRoom {
            create: true,
            visibility: r.visibility,
            members: r
                .members
                .into_iter()
                .map(|m| wire::RoomMember {
                    space_agent_id: m.space_agent_id,
                    role_label: m.role_label,
                })
                .collect(),
        }),
    })
}
fn patch(
    value: Option<String>,
    clear: Option<bool>,
) -> Result<Option<Option<String>>, BridgeError> {
    match (value, clear) {
        (Some(_), Some(true)) => Err(invalid("Choose either a new value or clear the field.")),
        (None, Some(true)) => Ok(Some(None)),
        (v, _) => Ok(v.map(Some)),
    }
}
pub(super) fn edit(d: StudioProjectEditProject) -> Result<wire::EditProject, BridgeError> {
    length(&d.description, 2000)?;
    Ok(wire::EditProject {
        expected_revision: d.expected_revision,
        name: d
            .name
            .as_deref()
            .map(|s| words(s, "project name", 80))
            .transpose()?,
        description: patch(d.description, d.clear_description)?,
        status: d.status,
        code: d.code,
        starts_on: patch(d.starts_on, d.clear_start)?,
        ends_on: patch(d.ends_on, d.clear_end)?,
        default_room_id: patch(d.default_room_id, d.clear_room)?,
    })
}
pub(super) fn ticket(d: StudioProjectCreateTicket) -> Result<wire::CreateTicket, BridgeError> {
    length(&d.description, 4000)?;
    if id_of(&d.client_request_id).is_none() {
        return Err(invalid("Choose a valid ticket request key."));
    }
    if d.acceptance
        .as_ref()
        .is_some_and(|list| list.len() > 8 || list.iter().any(|s| s.chars().count() > 300))
    {
        return Err(invalid(
            "Use up to eight acceptance criteria of 300 characters each.",
        ));
    }
    Ok(wire::CreateTicket {
        client_request_id: d.client_request_id,
        title: words(&d.title, "ticket title", 160)?,
        description: d.description,
        room_id: d.room_id,
        assignee: d.assignee.map(assignee),
        start: d.start,
        follows: d.follows,
        workflow: d.workflow,
        acceptance: d.acceptance,
        parent: d.parent,
    })
}

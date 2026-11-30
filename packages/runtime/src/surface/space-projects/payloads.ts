import type {
  StudioProjectRecord as Project,
  StudioProjectAssignee,
  StudioProjectCreateProject,
  StudioProjectCreateTicket,
  StudioProjectEditProject,
} from "@endue-ai/bridge";
import type { Draft } from "./forms";

const optional = (s: string) => s.trim() || undefined;
export function assignee(d: Draft): StudioProjectAssignee | undefined {
  return d.assigneeKind === "none" ? undefined : { kind: d.assigneeKind, id: d.assigneeId.trim() };
}
export function projectDraft(d: Draft): StudioProjectCreateProject {
  const fields: StudioProjectCreateProject = {
    name: d.name.trim(),
    code: d.code.trim(),
    description: optional(d.description),
    status: d.status,
    starts_on: optional(d.start),
    ends_on: optional(d.end),
    default_team_id: optional(d.team),
  };
  if (d.newRoom) {
    fields.room = {
      create: true,
      visibility: d.visibility,
      members: d.roomAgents
        .split(/[\s,]+/)
        .filter(Boolean)
        .map((space_agent_id) => ({ space_agent_id })),
    };
  } else fields.default_room_id = optional(d.room);
  return fields;
}
export function projectEdit(old: Project, d: Draft): StudioProjectEditProject {
  const fields: StudioProjectEditProject = { expected_revision: old.revision };
  if (d.name !== old.name) fields.name = d.name;
  if (old.code_provisional && d.code !== old.code) fields.code = d.code;
  if (d.status === "active" && old.status !== "active") fields.status = "active";
  if (d.description !== (old.description ?? "")) {
    if (d.description) fields.description = d.description;
    else fields.clearDescription = true;
  }
  if (d.start !== (old.starts_on ?? "")) {
    if (d.start) fields.starts_on = d.start;
    else fields.clearStart = true;
  }
  if (d.end !== (old.ends_on ?? "")) {
    if (d.end) fields.ends_on = d.end;
    else fields.clearEnd = true;
  }
  if (d.room !== (old.default_room_id ?? "")) {
    if (d.room) fields.default_room_id = d.room;
    else fields.clearRoom = true;
  }
  return fields;
}
export function ticketDraft(d: Draft, key: string): StudioProjectCreateTicket {
  return {
    title: d.title.trim(),
    client_request_id: key,
    description: optional(d.description),
    start: d.startNow || undefined,
    ...(d.workflow
      ? {
          workflow: true,
          parent: optional(d.parent),
          acceptance: d.acceptance
            .split("\n")
            .map((x) => x.trim())
            .filter(Boolean),
        }
      : { room_id: optional(d.room), follows: optional(d.follows), assignee: assignee(d) }),
  };
}

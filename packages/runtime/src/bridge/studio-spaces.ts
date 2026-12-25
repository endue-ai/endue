/**
 * studio.spaces.* on the browser stub (ADR 0129): two of the person's spaces, made up for the
 * fixtures. Launch has Miso at the front, Scout and Mailie taking part, work going on, results and
 * two rooms; Reading club is quiet. studioHandlers mounts these beside the agents, behind the same
 * checks (studio:manage, signed in).
 */
import {
  StubError,
  type StubHandlers,
  type StudioSpace,
  type StudioSpacesGetResult,
} from "@endue-ai/bridge";
import { sampleAgentId } from "./studio-fixtures";

/** One space and what studio.spaces.get answers beside it. */
export interface StudioSpaceRecord {
  space: StudioSpace;
  detail: Omit<StudioSpacesGetResult, "space">;
}

const iso = (epoch: number, minutesAgo: number) =>
  new Date(epoch - minutesAgo * 60_000).toISOString().replace(/\.\d{3}Z$/, "Z");
const SP = (n: number) => `sp_sample${String(n).padStart(3, "0")}`;

export function sampleSpaces(epoch: number): StudioSpaceRecord[] {
  const at = (minutesAgo: number) => iso(epoch, minutesAgo);
  const launch: StudioSpaceRecord = {
    space: {
      id: SP(1),
      revision: 1,
      canManage: true,
      canArchive: true,
      canRestore: true,
      key: "launch",
      name: "Launch",
      description: "Everything for the autumn launch",
      goal: "Ship the launch page and its first mail",
      status: "active",
      frontAgentId: sampleAgentId(1),
      avatarColor: "#B6A3F5",
      avatarGlyph: "🚀",
      summary: {
        activeWorkItems: 2,
        openAttentionItems: 1,
        latestResult: { id: "res_sample1", title: "Launch page draft", updatedAt: at(30) },
        lastActivityAt: at(2),
      },
      createdAt: at(60 * 24 * 6),
      updatedAt: at(2),
    },
    detail: {
      counts: { activeWorkItems: 2, openAttentionItems: 1, results: 4 },
      agents: [
        { agentId: sampleAgentId(1), roleKey: "generalist", front: true, permission: "admin" },
        { agentId: sampleAgentId(3), roleKey: "analyst", front: false, permission: "participant" },
        { agentId: sampleAgentId(2), roleKey: "writer", front: false, permission: "participant" },
      ],
      work: [
        {
          id: "wi_sample1",
          title: "Write the first mail",
          status: "in_progress",
          updatedAt: at(2),
        },
        { id: "wi_sample2", title: "Pick the hero image", status: "needs_you", updatedAt: at(12) },
      ],
      results: [
        { id: "res_sample1", title: "Launch page draft", kind: "document", updatedAt: at(30) },
        { id: "res_sample2", title: "Competitor table", kind: "table", updatedAt: at(240) },
      ],
      rooms: [
        {
          id: "room_sample1",
          name: "Copy",
          topic: "The launch mail",
          unreadCount: 3,
          lastMessageAt: at(2),
          discussing: true,
          threads: { active: 1, needsYou: 1, unread: 2 },
        },
        {
          id: "room_sample2",
          name: "Research",
          unreadCount: 0,
          lastMessageAt: at(300),
          discussing: false,
        },
      ],
      problems: [],
    },
  };
  const reading: StudioSpaceRecord = {
    space: {
      id: SP(2),
      revision: 1,
      canManage: true,
      canArchive: true,
      canRestore: true,
      key: "reading",
      name: "Reading club",
      description: "Books we read together",
      status: "active",
      frontAgentId: sampleAgentId(3),
      summary: { activeWorkItems: 0, openAttentionItems: 0, lastActivityAt: at(60 * 24 * 3) },
      createdAt: at(60 * 24 * 20),
      updatedAt: at(60 * 24 * 3),
    },
    detail: {
      counts: { activeWorkItems: 0, openAttentionItems: 0, results: 1 },
      agents: [
        { agentId: sampleAgentId(3), roleKey: "generalist", front: true, permission: "admin" },
      ],
      work: [],
      results: [
        {
          id: "res_sample3",
          title: "Notes on the first book",
          kind: "document",
          updatedAt: at(60 * 24 * 3),
        },
      ],
      rooms: [],
      problems: [],
    },
  };
  return [launch, reading];
}

/** studio.spaces.list and studio.spaces.get over `spaces`, each call passing `gate` first. */
export function spaceHandlers(
  spaces: StudioSpaceRecord[],
  gate: (caller: string | undefined) => void,
  activeAgent: (id: string) => boolean,
  now: () => string,
): StubHandlers {
  function editable(
    spaceId: string,
    caller: string | undefined,
    permission: "canManage" | "canArchive" | "canRestore" = "canManage",
  ) {
    gate(caller);
    if (caller !== "desk")
      throw new StubError("permission_denied", "Only the Desk shell can manage a space");
    const found = spaces.find((row) => row.space.id === spaceId);
    if (!found) throw new StubError("not_found", "Space not found");
    if (!found.space[permission]) throw new StubError("forbidden", "Permission denied");
    return found;
  }
  function save(found: StudioSpaceRecord, patch: Partial<StudioSpace>) {
    Object.assign(found.space, patch, {
      updatedAt: now(),
      revision: (found.space.revision ?? 0) + 1,
    });
    return { space: structuredClone(found.space) };
  }
  return {
    "studio.spaces.update": ({ spaceId, expectedRevision, name, goal }, caller) => {
      const found = editable(spaceId, caller);
      if (found.space.revision !== expectedRevision)
        throw new StubError("already_exists", "Reload the current space");
      return save(found, { name, goal });
    },
    "studio.spaces.archive": ({ spaceId }, caller) => {
      const found = editable(spaceId, caller, "canArchive");
      if (found.detail.work.some((item) => item.status === "in_progress"))
        throw new StubError("already_exists", "A run is active");
      return save(found, { status: "archived" });
    },
    "studio.spaces.restore": ({ spaceId }, caller) =>
      save(editable(spaceId, caller, "canRestore"), { status: "active" }),
    "studio.spaces.create": ({ name, goal, frontAgentId, participantAgentIds = [] }, caller) => {
      gate(caller);
      const members = [frontAgentId, ...participantAgentIds];
      if (
        !name.trim() ||
        [...name.trim()].length > 120 ||
        [...(goal ?? "")].length > 300 ||
        members.length > 10 ||
        new Set(members).size !== members.length ||
        !members.every(activeAgent)
      )
        throw new StubError("invalid_params", "Choose a name and distinct active agents");
      const createdAt = now();
      const record: StudioSpaceRecord = {
        space: {
          id: `sp_created_${spaces.length + 1}`,
          revision: 1,
          canManage: true,
          canArchive: true,
          canRestore: true,
          name: name.trim(),
          key: name.trim().toLowerCase(),
          status: "active",
          ...(goal?.trim() ? { goal: goal.trim() } : {}),
          frontAgentId,
          createdAt,
          updatedAt: createdAt,
        },
        detail: {
          counts: { activeWorkItems: 0, openAttentionItems: 0, results: 0 },
          agents: members.map((agentId) => ({
            agentId,
            front: agentId === frontAgentId,
            roleKey: "generalist",
            permission: agentId === frontAgentId ? "admin" : "participant",
          })),
          work: [],
          results: [],
          rooms: [],
          problems: [],
        },
      };
      spaces.unshift(record);
      return { space: structuredClone(record.space) };
    },
    "studio.spaces.list": ({ archived }, caller) => {
      gate(caller);
      const wanted = archived ? "archived" : "active";
      return {
        spaces: spaces
          .filter((s) => s.space.status === wanted)
          .map((s) => structuredClone(s.space)),
      };
    },
    "studio.spaces.get": ({ spaceId }, caller) => {
      gate(caller);
      const found = spaces.find((s) => s.space.id === spaceId);
      if (!found) throw new StubError("not_found", "Space not found");
      return structuredClone({ space: found.space, ...found.detail });
    },
  };
}

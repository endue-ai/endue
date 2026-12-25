/**
 * An agent's memory on the browser stub (ADR 0743; fixtures and the dev page, never shipped), as
 * the core's studio.memories.* answer: a page the newest first matching a search, one added by
 * hand, its words, pin or archive changed, one deleted, a promise moved on. Only the shell may.
 * Miso keeps twelve live memories (three of them rules) and one archived; the others keep none.
 */
import {
  StubError,
  type StubHandlers,
  type StudioCommitmentStatus,
  type StudioMemoryCategory,
  type StudioMemoryItem,
} from "@endue-ai/bridge";
import { sampleAgentId as AG } from "./studio-fixtures";

/** Memories by agent id, the newest first; tests edit them in place. */
export type StudioMemories = Record<string, StudioMemoryItem[]>;

const iso = (epoch: number, minutesAgo: number) =>
  new Date(epoch - minutesAgo * 60_000).toISOString().replace(/\.\d{3}Z$/, "Z");

export function sampleMemories(epoch: number): StudioMemories {
  let n = 0;
  const memory = (
    category: StudioMemoryCategory,
    text: string,
    ago: number,
    extra: Partial<StudioMemoryItem> = {},
  ): StudioMemoryItem => {
    n += 1;
    const keyed = category === "semantic" || category === "procedural";
    return {
      id: `mem_sample${String(n).padStart(3, "0")}`,
      category,
      text,
      ...(keyed ? { key: `key-${n}` } : {}),
      scope: "agent",
      ...(category === "prospective" ? { status: "open" as const } : {}),
      pinned: false,
      archived: false,
      source: "manual",
      createdAt: iso(epoch, ago),
      updatedAt: iso(epoch, ago),
      ...extra,
    };
  };
  return {
    [AG(1)]: [
      memory("prospective", "Send the weekly report by Friday morning.", 30),
      memory("prospective", "Book the dentist for next month.", 90, { status: "waiting" }),
      memory("procedural", "Put a source link on every summary.", 120, { pinned: true }),
      memory("procedural", "Answer briefly, in the person's language.", 200),
      memory("procedural", "Ask before moving anything on the calendar.", 300),
      memory("semantic", "Prefers meetings after 10:00.", 400),
      memory("semantic", "Competitors to watch: A, B and C.", 500),
      memory("semantic", "Works from Seoul (KST).", 600),
      memory("semantic", "Likes green tea.", 700),
      memory("episodic", "Moved Friday's dentist to 15:00.", 60 * 24),
      memory("episodic", "Archived 12 newsletters.", 60 * 48),
      memory("episodic", "Sent the Q3 summary to the team.", 60 * 72),
      memory("episodic", "Old: liked coffee.", 60 * 24 * 30, { archived: true }),
    ],
  };
}

/** How many live memories the agent keeps and how many are rules, as the board counts them. */
export function memoryCounts(memories: StudioMemories, agentId: string) {
  const live = (memories[agentId] ?? []).filter((m) => !m.archived);
  return {
    memories: live.length,
    rules: live.filter((m) => m.category === "procedural").length,
    more: false,
  };
}

export function memoryHandlers(
  memories: StudioMemories,
  gate: (caller: string | undefined) => void,
  at: () => string,
): StubHandlers {
  const shell = (caller: string | undefined) => {
    gate(caller);
    if (caller !== "desk")
      throw new StubError("permission_denied", "only the shell reads memories");
  };
  const find = (agentId: string, memoryId: string) => {
    const found = memories[agentId]?.find((m) => m.id === memoryId);
    if (!found) throw new StubError("not_found", "memory not found");
    return found;
  };
  let made = 0;
  return {
    "studio.memories.list": ({ agentId, query, page, limit }, caller) => {
      shell(caller);
      const q = query?.toLowerCase();
      const all = (memories[agentId] ?? []).filter((m) => !q || m.text.toLowerCase().includes(q));
      const size = Math.min(Math.max(limit ?? 50, 1), 100);
      const from = (Math.max(page ?? 1, 1) - 1) * size;
      return {
        memories: structuredClone(all.slice(from, from + size)),
        total: all.length,
        hasMore: from + size < all.length,
      };
    },
    "studio.memories.create": ({ agentId, category, text, key, pinned }, caller) => {
      shell(caller);
      const keyed = category === "semantic" || category === "procedural";
      if (keyed && !key?.trim())
        throw new StubError("invalid_params", `key is required for ${category} memory`);
      made += 1;
      const memory: StudioMemoryItem = {
        id: `mem_made${String(made).padStart(3, "0")}`,
        category,
        text: text.trim(),
        ...(keyed && key ? { key: key.trim() } : {}),
        scope: "agent",
        ...(category === "prospective" ? { status: "open" as const } : {}),
        pinned: pinned ?? false,
        archived: false,
        source: "manual",
        createdAt: at(),
        updatedAt: at(),
      };
      memories[agentId] = [memory, ...(memories[agentId] ?? [])];
      return { memory: structuredClone(memory) };
    },
    "studio.memories.update": ({ agentId, memoryId, text, pinned, archived }, caller) => {
      shell(caller);
      const changes = [text, pinned, archived].filter((v) => v !== undefined).length;
      if (changes !== 1)
        throw new StubError(
          "invalid_params",
          "Change one thing at a time: text, pinned or archived.",
        );
      const memory = find(agentId, memoryId);
      if (text !== undefined) memory.text = text.trim();
      if (pinned !== undefined) memory.pinned = pinned;
      if (archived !== undefined) memory.archived = archived;
      memory.updatedAt = at();
      return { memory: structuredClone(memory) };
    },
    "studio.memories.remove": ({ agentId, memoryId }, caller) => {
      shell(caller);
      find(agentId, memoryId);
      memories[agentId] = (memories[agentId] ?? []).filter((m) => m.id !== memoryId);
      return { removed: true };
    },
    "studio.memories.transition": ({ agentId, memoryId, status }, caller) => {
      shell(caller);
      const memory = find(agentId, memoryId);
      if (memory.category !== "prospective")
        throw new StubError("invalid_params", "only prospective memory has a status");
      const ended: StudioCommitmentStatus[] = ["done", "cancelled", "failed"];
      if (memory.status && ended.includes(memory.status))
        throw new StubError("already_exists", `commitment already ${memory.status}`);
      memory.status = status;
      return { memory: structuredClone(memory) };
    },
  };
}

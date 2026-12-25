/**
 * How much each store holds and when it was last written (ADR 0667), read through the bridge
 * (memory, what she learned, conversations, hand-offs, phones, her name, what was on screen) and the shell storage. Memory, conversations and hand-offs are read
 * page by page; a store that cannot be read says so and the others still answer.
 */
import type { BridgeClient } from "@endue-ai/bridge";
import { KEEPS, type Keep, type KeepId } from "./registry";
import { erasedNow, type ShellStorage, writtenAt } from "./written";

export interface KeepsCtx {
  wall(): number;
  bridge: {
    storage: ShellStorage;
    audio?: { wake?: { forget(): Promise<void> }; speaker?: { forget(): Promise<void> } };
  };
  runtime: {
    settings: { get<T>(key: string): T | undefined; set(key: string, value: unknown): unknown };
  };
}
export type KeepsCore = Pick<BridgeClient, "call">;

export interface KeepState {
  id: KeepId;
  /** Entries, in the store's own unit, where it has one. */
  count?: number;
  /** Bytes kept, for a store without a unit. */
  bytes?: number;
  /** When it was last written (ms), where that is known. */
  at?: number;
  /** It could not be read. */
  failed?: true;
  /** Erased since the desk started, and held in memory until it restarts. */
  restart?: true;
}

const READ = { permission: "memory:read" } as const;
const CONVERSE = { permission: "brain:converse" } as const;
/** How many pages a store is read to at most. */
const PAGES = 40;

const timeOf = (text: string | undefined): number | undefined => {
  if (!text) return undefined;
  const at = Date.parse(text);
  return Number.isFinite(at) ? at : undefined;
};
const latest = (...times: (number | undefined)[]): number | undefined => {
  const known = times.filter((t): t is number => t !== undefined);
  return known.length ? Math.max(...known) : undefined;
};
const bytesOf = (value: unknown): number =>
  value === undefined || value === null
    ? 0
    : new TextEncoder().encode(JSON.stringify(value)).length;

type Counted = Pick<KeepState, "count" | "at">;
type Shelled = { bytes: number; at?: number };

async function memory(core: KeepsCore, kind: "fact" | "episode"): Promise<Counted> {
  let count = 0;
  let at: number | undefined;
  let cursor: string | undefined;
  for (let page = 0; page < PAGES; page++) {
    const found = await core.call("memory.list", {
      kind,
      limit: 500,
      scope: READ,
      ...(cursor ? { cursor } : {}),
    });
    count += found.entries.length;
    for (const entry of found.entries)
      at = latest(at, timeOf(entry.kind === "fact" ? (entry.updated ?? entry.at) : entry.at));
    if (!found.next) break;
    cursor = found.next;
  }
  return { count, at };
}

/** What she learned while she worked (ADR 0443): every lesson kept, believed or not. */
async function lessons(core: KeepsCore): Promise<Counted> {
  const found = await core.call("memory.lessons.list", { scope: READ });
  return {
    count: found.lessons.length,
    at: latest(...found.lessons.map((l) => timeOf(l.updated))),
  };
}

async function conversations(core: KeepsCore): Promise<Counted> {
  let count = 0;
  let at: number | undefined;
  let offset = 0;
  for (let page = 0; page < PAGES; page++) {
    const found = await core.call("brain.conversations.list", {
      limit: 200,
      scope: CONVERSE,
      ...(offset ? { offset } : {}),
    });
    count += found.conversations.length;
    for (const c of found.conversations) at = latest(at, timeOf(c.updatedAt));
    if (found.next === undefined) break;
    offset = found.next;
  }
  return { count, at };
}

async function delegations(core: KeepsCore): Promise<Counted> {
  let count = 0;
  let at: number | undefined;
  let offset = 0;
  for (let page = 0; page < PAGES; page++) {
    const found = await core.call("brain.delegations.list", {
      limit: 200,
      scope: CONVERSE,
      ...(offset ? { offset } : {}),
    });
    count += found.tasks.length;
    for (const task of found.tasks) at = latest(at, timeOf(task.updatedAt));
    if (found.next === undefined) break;
    offset = found.next;
  }
  return { count, at };
}

async function phones(core: KeepsCore): Promise<Counted> {
  const { status } = await core.call("phone.status", {});
  const at = latest(...status.devices.map((d) => timeOf(d.seenAt ?? d.pairedAt)));
  return { count: status.devices.length, at };
}

/** The chat paired in the person's messenger (ADR 0960): one, or a bot that waits for its chat. */
async function messenger(core: KeepsCore): Promise<Counted> {
  const { status } = await core.call("messenger.status", {});
  return { count: status.bot ? 1 : 0, at: timeOf(status.person?.pairedAt) };
}

/** The friends whose Erises may write to her, and who asked or was asked to be one (ADR 0963). */
async function friends(core: KeepsCore): Promise<Counted> {
  const { friends, waiting, asked } = (await core.call("friends.status", {})).status;
  const at = latest(
    ...friends.map((f) => timeOf(f.since)),
    ...[...waiting, ...asked].map((one) => timeOf(one.at)),
  );
  return { count: friends.length + waiting.length + asked.length, at };
}

/** The times the person said she spoke at the wrong time, kept in the core's store (ADR 0632). */
async function timing(core: KeepsCore): Promise<Counted> {
  const { notes } = await core.call("attention.notes", {});
  return { count: notes.length, at: latest(...notes.map((note) => timeOf(note.at))) };
}

/** What was on screen (ADR 0852): the moments the core keeps, the last one seen latest. */
async function seen(core: KeepsCore): Promise<Counted> {
  const status = await core.call("seen.status", {});
  return { count: status.kept, at: timeOf(status.newest) };
}

/** Her name's sayings, kept as features in the core's store of the desk (ADR 0503). */
async function wake(core: KeepsCore): Promise<Counted> {
  const { value } = await core.call("store.get", { key: "audio.wake" });
  const sayings = (value as { sayings?: unknown } | null | undefined)?.sayings;
  return { count: Array.isArray(sayings) ? sayings.length : 0 };
}

/** The voice check's sayings, kept as embeddings in the core's store of the desk (ADR 0613). */
async function voice(core: KeepsCore): Promise<Counted> {
  const { value } = await core.call("store.get", { key: "audio.speaker" });
  const sayings = (value as { sayings?: unknown } | null | undefined)?.sayings;
  return { count: Array.isArray(sayings) ? sayings.length : 0 };
}

async function shell(ctx: KeepsCtx, keys: readonly string[]): Promise<Shelled> {
  const values = await Promise.all(keys.map((key) => ctx.bridge.storage.get<unknown>(key)));
  const times = await writtenAt(ctx.bridge.storage);
  const bytes = values.reduce<number>((sum, value) => sum + bytesOf(value), 0);
  return { bytes, at: latest(...keys.map((key) => times[key])) };
}

const listOf = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);

/** What a store holds where it lives, apart from its shell keys. */
function own(ctx: KeepsCtx, core: KeepsCore, where: Keep["where"]): Promise<Counted> | Counted {
  switch (where.kind) {
    case "memory":
      return memory(core, where.memory);
    case "lessons":
      return lessons(core);
    case "conversations":
      return conversations(core);
    case "delegations":
      return delegations(core);
    case "phones":
      return phones(core);
    case "messenger":
      return messenger(core);
    case "friends":
      return friends(core);
    case "timing":
      return timing(core);
    case "seen":
      return seen(core);
    case "wake":
      return wake(core);
    case "voice":
      return voice(core);
    case "setting":
      return { count: listOf(ctx.runtime.settings.get<unknown>(where.key)).length };
    default:
      return {};
  }
}

/** One store, now. */
export async function readKeep(ctx: KeepsCtx, core: KeepsCore, keep: Keep): Promise<KeepState> {
  const keys = keep.keys ?? [];
  const erased = keep.held && keys.some((key) => erasedNow(ctx.bridge.storage, key));
  const restart = erased ? { restart: true as const } : {};
  try {
    const counted = await own(ctx, core, keep.where);
    const kept: Shelled = keys.length ? await shell(ctx, keys) : { bytes: 0 };
    const at = latest(counted.at, kept.at);
    const size = counted.count !== undefined ? { count: counted.count } : { bytes: kept.bytes };
    return { id: keep.id, ...size, ...(at !== undefined ? { at } : {}), ...restart };
  } catch {
    return { id: keep.id, failed: true, ...restart };
  }
}

/** Every store, each on its own: one that fails does not stop the rest. */
export function readKeeps(ctx: KeepsCtx, core: KeepsCore): Promise<KeepState[]> {
  return Promise.all(KEEPS.map((keep) => readKeep(ctx, core, keep)));
}

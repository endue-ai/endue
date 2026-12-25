// A desk's stores, faked for the keeps tests (ADR 0667): a core answering memory, conversations,
// hand-offs, phones, timing notes, the wake sayings, the voice check's (ADR 0613), what was on
// screen (ADR 0852) and what she learned; shell storage stamped as the desk stamps it; settings.
import { vi } from "vitest";
import { emptyState, Store } from "../shell/state";
import type { EraseCtx } from "./erase";
import type { KeepsCore } from "./read";
import { stampWrites } from "./written";

export const T0 = Date.parse("2026-12-12T09:00:00Z");

export interface FakeDesk {
  ctx: EraseCtx;
  core: KeepsCore;
  call: ReturnType<typeof vi.fn>;
  kept: Map<string, unknown>;
  settings: Map<string, unknown>;
  said: string[];
  /** Methods that answer with an error. */
  failing: Set<string>;
  facts: { id: string; at: string; updated?: string }[];
  conversations: { conversationId: string; updatedAt: string; current?: boolean }[];
  lessons: { id: string; updated: string }[];
}

export function fakeDesk(): FakeDesk {
  const kept = new Map<string, unknown>();
  const settings = new Map<string, unknown>();
  const failing = new Set<string>();
  const said: string[] = [];
  const facts = [
    { id: "f1", at: "2026-12-10T08:00:00Z" },
    { id: "f2", at: "2026-12-10T08:00:00Z", updated: "2026-12-11T10:00:00Z" },
    { id: "f3", at: "2026-12-09T08:00:00Z" },
  ];
  const conversations = [
    { conversationId: "c1", updatedAt: "2026-12-12T07:00:00Z", current: true },
    { conversationId: "c2", updatedAt: "2026-12-11T07:00:00Z" },
  ];
  const tasks = [{ id: 1, updatedAt: "2026-12-11T12:00:00Z" }];
  const lessons = [
    { id: "les_00000001", updated: "2026-12-10T08:00:00Z" },
    { id: "les_00000002", updated: "2026-12-12T06:00:00Z" },
  ];
  const devices = [
    { id: "p1", name: "iPhone", pairedAt: "2026-12-01T00:00:00Z", seenAt: "2026-12-12T08:00:00Z" },
  ];
  // The chat paired in the person's messenger (ADR 0960).
  const chats = [
    {
      bot: { username: "eris_bot", name: "Eris" },
      person: { name: "Dana", pairedAt: "2026-12-10T09:00:00Z" },
    },
  ];
  // The friends whose Erises may write to her (ADR 0963).
  const friends = [
    {
      id: "did:wba:endue.id:agents:jimin",
      handle: "jimin",
      name: "Jimin",
      since: "2026-12-11T09:00:00Z",
      freeTimes: true,
    },
  ];
  const notes = [
    { at: "2026-12-12T08:30:00Z", saidAt: "2026-12-12T08:29:40Z", signals: ["typing"] },
    { at: "2026-12-11T15:00:00Z", saidAt: "2026-12-11T14:59:30Z", signals: ["meeting"] },
  ];
  let wake: unknown = { sayings: [[0.1], [0.2], [0.3]] };
  // What was on screen (ADR 0852): moments the core keeps.
  let seen = 5;
  let voice: unknown = { model: "v", sayings: ["0.1", "0.2", "0.3", "0.4"] };
  const call = vi.fn(async (method: string, params: Record<string, unknown>) => {
    if (failing.has(method)) throw new Error(`${method} failed`);
    switch (method) {
      case "memory.list": {
        if (params.kind === "episode") return { entries: [] };
        // Two pages: two facts, then the rest.
        const from = params.cursor === "next" ? 2 : 0;
        const page = facts
          .slice(from, from + 2)
          .map((f) => ({ kind: "fact", text: "x", by: "eris", ...f }));
        return from === 0 && facts.length > 2 ? { entries: page, next: "next" } : { entries: page };
      }
      case "memory.forget":
        if (params.kind === "fact") facts.splice(0);
        return { forgotten: 1 };
      case "memory.lessons.list":
        return { lessons: lessons.map((l) => ({ what: "word", key: "k", value: "v", ...l })) };
      case "memory.lessons.forget":
        return { forgotten: lessons.splice(0).length };
      case "brain.conversations.list":
        return {
          conversations: conversations.map((c) => ({
            ...c,
            title: "t",
            startedAt: c.updatedAt,
            lines: 2,
          })),
        };
      case "brain.conversations.delete": {
        const at = conversations.findIndex((c) => c.conversationId === params.conversationId);
        if (conversations[at]?.current) throw new Error("the current conversation stays");
        conversations.splice(at, 1);
        return {};
      }
      case "brain.delegations.list":
        return { tasks };
      case "brain.delegations.clear":
        return { cleared: tasks.splice(0).length };
      case "phone.status":
        return { status: { enabled: true, state: "off", devices } };
      case "messenger.status":
        return { status: { service: "telegram", state: chats.length ? "on" : "off", ...chats[0] } };
      case "messenger.disconnect":
        chats.length = 0;
        return { status: { service: "telegram", state: "off" } };
      case "friends.turnOff":
        if (params.forget) friends.length = 0;
        return { status: { state: "off", friends, waiting: [], asked: [] } };
      case "friends.status":
        return { status: { state: "on", friends, waiting: [], asked: [] } };
      case "phone.unpair":
        devices.splice(
          devices.findIndex((d) => d.id === params.deviceId),
          1,
        );
        return {};
      case "attention.notes":
        return { notes };
      case "attention.forget":
        return { forgotten: notes.splice(0).length };
      case "seen.status":
        return {
          on: true,
          kept: seen,
          bytes: seen * 512,
          days: 7,
          newest: "2026-12-12T08:45:00.000Z",
        };
      case "seen.forget": {
        const forgotten = seen;
        seen = 0;
        return { forgotten };
      }
      case "store.get":
        if (params.key === "audio.speaker") return { value: voice };
        return params.key === "audio.wake" ? { value: wake } : {};
      default:
        throw new Error(`unexpected ${method}`);
    }
  });
  const now = T0;
  const inner = {
    get: async <T>(key: string) => kept.get(key) as T | undefined,
    set: async (key: string, value: unknown) => void kept.set(key, value),
  };
  const ctx: EraseCtx = {
    wall: () => now,
    store: new Store(emptyState("ko")),
    eris: { say: (text) => said.push(text) },
    bridge: {
      storage: stampWrites(inner, () => now),
      audio: {
        wake: {
          forget: vi.fn(async () => {
            wake = { sayings: [] };
          }),
        },
        speaker: {
          forget: vi.fn(async () => {
            voice = { sayings: [] };
          }),
        },
      },
    },
    runtime: {
      settings: {
        get: <T>(key: string) => settings.get(key) as T | undefined,
        set: (key: string, value: unknown) => void settings.set(key, value),
      },
    },
  };
  return {
    ctx,
    core: { call } as unknown as KeepsCore,
    call,
    kept,
    settings,
    said,
    failing,
    facts,
    conversations,
    lessons,
  };
}

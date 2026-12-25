// The task panel's Open session (ADR 0763): an agent's screen is opened on one of its sessions,
// whether the screen is drawn already or comes with the opening.
import { describe, expect, it, vi } from "vitest";
import type { Ctx } from "../shell/actions";
import { emptyState, Store } from "../shell/state";
import { hearSessions, selectLocalAgent } from "./local-agents";

vi.mock("../shell/windows", () => ({ openView: vi.fn() }));

const desk = () => ({ store: new Store(emptyState("en")) }) as unknown as Ctx;

describe("opening an agent's screen on a session", () => {
  it("gives a drawn screen the session at once", () => {
    const ctx = desk();
    const heard: string[] = [];
    const off = hearSessions(ctx, "claude", (id) => heard.push(id));
    selectLocalAgent(ctx, "claude", "s-1");
    selectLocalAgent(ctx, "codex", "s-2");
    expect(heard).toEqual(["s-1"]);
    off();
    selectLocalAgent(ctx, "claude", "s-3");
    expect(heard).toEqual(["s-1"]);
  });

  it("keeps the session for a screen drawn after, once", async () => {
    const ctx = desk();
    selectLocalAgent(ctx, "codex", "s-2");
    const heard: string[] = [];
    hearSessions(ctx, "codex", (id) => heard.push(id));
    await Promise.resolve();
    expect(heard).toEqual(["s-2"]);
    const again: string[] = [];
    hearSessions(ctx, "codex", (id) => again.push(id));
    await Promise.resolve();
    expect(again).toEqual([]);
  });

  it("opens the screen without a session as before", () => {
    const ctx = desk();
    const heard: string[] = [];
    hearSessions(ctx, "claude", (id) => heard.push(id));
    selectLocalAgent(ctx, "claude");
    expect(heard).toEqual([]);
  });
});

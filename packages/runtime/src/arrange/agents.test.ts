// The agents' windows (ADR 1001): every one on the agent bar opens in one act, or so many, or those
// that are named, and they close in one. What the command takes names the agents there are.
import type { LocalAgent, StudioAgent } from "@endue-ai/bridge";
import { afterEach, describe, expect, it } from "vitest";
import { desktopId, windowsOf } from "../shell/actions";
import { emptyEndue } from "../system/endue-ids";
import { CLOSE_AGENTS, defineAgentWindows, MOST, NAMED, OPEN_AGENTS } from "./agents";
import { at, windowDesk } from "./control-fixtures";

const program = (id: "claude" | "codex", name: string) => ({ id, name }) as LocalAgent;
const agent = (id: string, name: string, more: Partial<StudioAgent> = {}) =>
  ({ id, name, slug: `${id}-slug`, status: "active", ...more }) as StudioAgent;
const many = (n: number) => Array.from({ length: n }, (_, i) => agent(`m${i}`, `Agent ${i}`));

let off: (() => void) | undefined;
afterEach(() => {
  off?.();
  off = undefined;
});

/** The desk with Claude Code, Codex and `agents` of endue's on its bar. */
async function desk(agents: StudioAgent[]) {
  const d = await windowDesk();
  const bar = (agents: StudioAgent[]) =>
    d.store.set({ endue: { ...emptyEndue(), state: "ready", agents } });
  d.store.set({ localAgents: [program("claude", "Claude Code"), program("codex", "Codex")] });
  bar(agents);
  off = defineAgentWindows(d.ctx);
  await d.commands.settled();
  const here = (desktop?: string) => windowsOf(d.store.get(), desktop).map((p) => p.id);
  const run = (args?: unknown) => d.commands.run(OPEN_AGENTS, args);
  /** The names the command's own schema gives. */
  const named = async () => {
    await d.commands.settled();
    const { argsSchema } = d.commands.list().find(({ id }) => id === OPEN_AGENTS) ?? {};
    const takes = argsSchema as { properties: { agents: { items: { enum?: string[] } } } };
    return takes.properties.agents.items.enum;
  };
  return { ...d, bar, here, run, named };
}

const TWO = [agent("a", "Ada"), agent("b", "베타 에이전트")];
const NAMES = ["Claude Code", "Codex", "Ada", "베타 에이전트"];
const VIEWS = ["local:claude", "local:codex", "endue-agent:a", "endue-agent:b"];

describe("desk.windows.open-agents", () => {
  it("opens every agent on the bar at once, the last in front", async () => {
    const d = await desk(TWO);
    const sizes: number[] = [];
    d.store.watch(
      (s) => windowsOf(s).length,
      (n) => sizes.push(n),
    );
    expect(await d.run()).toEqual({ opened: NAMES, open: [], left: 0 });
    expect(d.here()).toEqual(expect.arrayContaining(["notes", ...VIEWS]));
    expect(d.store.get().focused).toBe("endue-agent:b");
    // One change of the desk: it makes no room for, and asks nothing about, one of several.
    expect(sizes).toEqual([7]);
  });

  it("brings those open here forward, and leaves those on another desktop where they are", async () => {
    const d = await desk(TWO);
    await d.wm.edit([
      { op: "place", desktop: "1", placement: at("local:claude", 40, 40) },
      { op: "place", desktop: "2", placement: at("endue-agent:a", 40, 40) },
      { op: "focus", window: "notes" },
    ]);
    expect(await d.run()).toEqual({
      opened: ["Codex", "베타 에이전트"],
      open: ["Claude Code", "Ada"],
      left: 0,
    });
    expect(desktopId(d.store.get())).toBe("1");
    expect(d.here("2").sort()).toEqual(["endue-agent:a", "tomorrow"]);
    // Asked again there is none to open, and one that is covered comes in front again.
    await d.wm.edit([{ op: "focus", window: "notes" }]);
    expect(await d.run()).toMatchObject({ opened: [], left: 0 });
    expect(VIEWS).toContain(d.store.get().focused);
    expect(desktopId(d.store.get())).toBe("1");
  });

  it("goes to one of them where all are open on another desktop", async () => {
    const d = await desk([]);
    await d.wm.edit(
      ["local:claude", "local:codex"].map((id) => ({
        op: "place" as const,
        desktop: "2",
        placement: at(id, 40, 40),
      })),
    );
    expect(await d.run()).toEqual({ opened: [], open: ["Claude Code", "Codex"], left: 0 });
    expect(desktopId(d.store.get())).toBe("2");
    expect(d.store.get().focused).toBe("local:claude");
  });

  it("opens so many of those that are not open, the first on the bar", async () => {
    const d = await desk(TWO);
    expect(await d.run({ count: 1 })).toEqual({ opened: ["Claude Code"], open: [], left: 0 });
    expect(await d.run({ count: 2 })).toMatchObject({ opened: ["Codex", "Ada"], left: 0 });
    // More than there are: the rest of them.
    expect(await d.run({ count: 9 })).toMatchObject({ opened: ["베타 에이전트"], left: 0 });
    expect(await d.run({ count: 1 })).toEqual({ opened: [], open: NAMES, left: 0 });
    for (const count of [0, -1, 1.5, "2"]) await expect(d.run({ count })).rejects.toThrow();
  });

  it("opens those it names, wherever their windows are", async () => {
    const d = await desk(TWO);
    expect(await d.run({ agents: ["베타 에이전트"] })).toMatchObject({ opened: ["베타 에이전트"] });
    expect(d.store.get().focused).toBe("endue-agent:b");
    await d.wm.edit([
      { op: "place", desktop: "2", placement: at("endue-agent:a", 40, 40) },
      { op: "put-away", id: "endue-agent:b", name: "Beta", now: 0 },
    ]);
    // Out of the drawer, on the desktop in front.
    expect(await d.run({ agents: ["베타 에이전트"] })).toMatchObject({ opened: ["베타 에이전트"] });
    expect(d.store.get().drawer).toEqual([]);
    // The desk goes to the one that is open, and what is not opens beside it.
    expect(await d.run({ agents: ["Codex", "Ada", "Ada"] })).toEqual({
      opened: ["Codex"],
      open: ["Ada"],
      left: 0,
    });
    expect(desktopId(d.store.get())).toBe("2");
    expect(d.here().sort()).toEqual(["endue-agent:a", "local:codex", "tomorrow"]);
  });

  it("opens at most so many windows a call, and says how many are left", async () => {
    const d = await desk(many(MOST + 4));
    expect(await d.run()).toMatchObject({ opened: { length: MOST }, left: 6 });
    expect(await d.run()).toMatchObject({ opened: { length: 6 }, open: { length: MOST }, left: 0 });
    expect(d.here()).toHaveLength(3 + MOST + 6);
  });

  it("names the agents there are in what it takes, as they come and go", async () => {
    const d = await desk(TWO);
    expect(await d.named()).toEqual([...NAMES].sort());
    await expect(d.run({ agents: ["Beta"] })).rejects.toThrow();
    // Two of one name are told apart by their addresses, one without a name goes by its own.
    d.bar([
      agent("a", "Ada"),
      agent("b", " Ada "),
      agent("c", "", { slug: "see" }),
      agent("d", "베타"),
    ]);
    d.store.set({ localAgents: [] });
    expect(await d.named()).toEqual(["Ada (a-slug)", "Ada (b-slug)", "see", "베타"]);
    d.bar([]);
    expect(await d.named()).toBeUndefined();
    await expect(d.run()).rejects.toThrow(/No agent to open/);
  });

  it("names none of more than so many, and takes a name or an id then", async () => {
    const d = await desk(many(NAMED + 1));
    expect(await d.named()).toBeUndefined();
    expect(await d.run({ agents: ["Agent 7", "m8", "m7"] })).toMatchObject({
      opened: ["Agent 7", "Agent 8"],
    });
    await expect(d.run({ agents: ["Agent 700"] })).rejects.toThrow(
      /No agent is called “Agent 700”/,
    );
    await expect(d.run({ agents: [] })).rejects.toThrow();
  });
});

describe("desk.windows.close-agents", () => {
  it("closes the agents' windows of the desktop in front and nothing else", async () => {
    const d = await desk(TWO);
    await d.run();
    await d.wm.edit([{ op: "place", desktop: "2", placement: at("agent:x", 40, 40) }]);
    expect(await d.commands.run(CLOSE_AGENTS)).toEqual({ closed: 4 });
    expect(d.here().sort()).toEqual(["calendar", "notes", "reference"]);
    expect(d.here("2").sort()).toEqual(["agent:x", "tomorrow"]);
    await expect(d.commands.run(CLOSE_AGENTS)).rejects.toThrow(/No agent window on this desktop/);
  });
});

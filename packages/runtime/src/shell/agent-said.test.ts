// @vitest-environment jsdom
// What an agent Eris asked answered, beside its face (ADR 0769): her thread to it raises its
// profile, the bubble says it answered, how long it took and its reply's first line, or that it
// failed and why; it goes with the thread, hides while the screen is shared, and a press opens the
// session the answer is in.
import type { LocalAgent, LocalAgentRun } from "@endue-ai/bridge";
import { afterEach, describe, expect, it } from "vitest";
import { Attention } from "../attention/state";
import { ManualClock } from "../clock";
import type { ErisTask } from "../eris/tasks";
import type { PlacedThread } from "../eris/threads";
import type { Row } from "../eris/turn-model";
import { heldWindows } from "../wm/host";
import { testWindowManager } from "../wm/testing";
import { takeDesk } from "../wm/view";
import { mountAgentFloats } from "./agent-floats";
import { agentSaid, saidHead } from "./agent-said";
import type { ShellCtx } from "./context";
import { emptyState, Store } from "./state";
import { Ticker } from "./ticker";

const cleanups: (() => void)[] = [];
afterEach(() => {
  for (const off of cleanups.splice(0)) off();
  document.body.replaceChildren();
});

const row = (more: Partial<Row>): Row => ({
  key: "agent:codex",
  kind: "agent",
  name: "Codex",
  agent: "codex",
  state: "working",
  calls: 1,
  ...more,
});
const task = (steps: Row[]): ErisTask =>
  ({
    key: 3,
    n: 1,
    line: "Send Codex a test",
    spoken: false,
    state: "running",
    startedAt: 0,
    calls: 1,
    steps,
  }) as ErisTask;
const thread = (more: Partial<PlacedThread> = {}): PlacedThread => ({
  id: "3:agent:codex",
  task: 3,
  place: "agent:codex",
  kind: "agent",
  name: "Codex",
  view: "local:codex",
  colour: "blue",
  phase: "on",
  since: 0,
  level: 1,
  calls: 1,
  lead: true,
  windows: [],
  on: "float",
  ...more,
});

function setup() {
  const shell = document.createElement("div");
  shell.className = "shell";
  document.body.append(shell);
  const store = new Store({
    ...emptyState("ko"),
    localAgents: [{ id: "codex", name: "Codex" } as LocalAgent],
  });
  const wm = testWindowManager();
  wm.connect((published) => takeDesk(store, published));
  const ticker = new Ticker(new ManualClock());
  const attention = new Attention();
  const ctx = {
    store,
    wm,
    held: heldWindows(),
    ticker,
    attention,
    reduced: () => true,
    tr: (key: string) => key,
    runtime: { shortcuts: { focused: null }, focusSurface: () => {}, followSurface: () => {} },
    bridge: { agents: { card: async () => ({}) } },
  } as unknown as ShellCtx;
  cleanups.push(mountAgentFloats(shell, ctx), () => ticker.dispose());
  const bubble = () => shell.querySelector<HTMLElement>(".agent-float-said");
  return { shell, store, bubble, attention };
}

const settle = () => new Promise((r) => setTimeout(r, 0));

describe("what an agent answered, by its face", () => {
  it("reads the answer off her task's row while her thread to the agent stays", () => {
    const s = { erisThreads: [thread()], erisTasks: [task([row({})])] };
    expect(agentSaid(s, "local:codex"), "nothing while it works").toBeUndefined();
    const done = {
      ...s,
      erisTasks: [task([row({ state: "done", gist: "네, 잘 들립니다.", took: 18_800 })])],
    };
    expect(agentSaid(done, "local:codex")).toEqual({
      state: "done",
      line: "네, 잘 들립니다.",
      took: 18_800,
    });
    expect(saidHead("ko", { state: "done", line: "", took: 18_800 })).toBe("답함 · 18.8초");
    const failed = {
      ...s,
      erisTasks: [
        task([row({ state: "failed", message: "Not inside a trusted directory", took: 28_900 })]),
      ],
    };
    expect(agentSaid(failed, "local:codex")).toMatchObject({
      state: "failed",
      line: "Not inside a trusted directory",
    });
    expect(saidHead("en", { state: "failed", line: "", took: 28_900 })).toBe("failed · 28.9 s");
    expect(agentSaid({ ...done, erisThreads: [thread({ phase: "back" })] }, "local:codex")).toBe(
      undefined,
    );
  });

  it("raises the face her thread goes to and shows the bubble on it, which opens the session", async () => {
    const { store, bubble, attention } = setup();
    store.set({ erisThreads: [thread()], erisTasks: [task([row({})])] });
    await settle();
    expect(store.get().floats).toEqual([{ view: "local:codex", raised: true }]);
    expect(bubble(), "no bubble while it works").toBeNull();
    store.set({
      erisTasks: [task([row({ state: "done", gist: "네, 잘 들립니다.", took: 18_800 })])],
      localRuns: [
        { runId: "r1", agent: "codex", state: "done", sessionId: "s-9" } as LocalAgentRun,
      ],
      erisRuns: ["r1"],
    });
    await settle();
    expect(bubble()?.hidden).toBe(false);
    expect(bubble()?.dataset.state).toBe("done");
    expect(bubble()?.textContent).toBe("답함 · 18.8초네, 잘 들립니다.");
    // While the screen is shared, it hides; back again after.
    attention.take({ ...attention.now(), hud: false });
    await settle();
    expect(bubble()?.hidden).toBe(true);
    attention.take({ ...attention.now(), hud: true });
    await settle();
    expect(bubble()?.hidden).toBe(false);
    // Its thread runs back as the task ends: the face goes, and the bubble with it.
    store.set({ erisThreads: [thread({ phase: "back" })] });
    await settle();
    expect(store.get().floats).toEqual([]);
    expect(bubble()).toBeNull();
  });
});

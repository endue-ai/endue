// @vitest-environment jsdom
// What an agent Eris asked answered, beside its face (ADR 0770): her thread to it raises its
// profile, the bubble says it answered, how long it took and its reply's gist, or that it
// failed and why, or that no reason came (ADR 0793); it goes with the thread, hides while the screen
// is shared, stands left of the face at the desk's right edge, and a press opens the session the
// answer is in.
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
import { windowShowing } from "./agent-ref";
import { agentSaid, saidChip, saidLine, saidMeta, sideOf } from "./agent-said";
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
  const part = (selector: string) => bubble()?.querySelector(selector)?.textContent;
  return { shell, store, bubble, part, attention };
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
    const said = agentSaid(done, "local:codex");
    expect(said).toEqual({
      id: "task:3:agent:codex",
      state: "done",
      line: "네, 잘 들립니다.",
      took: 18_800,
    });
    expect(saidChip("ko", { state: "done" })).toBe("답함");
    if (said) expect(saidMeta("ko", said)).toBe("18.8초");
    if (said) expect(saidMeta("ko", said, 150_000)).toBe("2분 전 · 18.8초");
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
    expect(saidChip("en", { state: "failed" })).toBe("failed");
    expect(saidMeta("en", { id: "x", state: "failed", line: "", took: 28_900 }, 0)).toBe(
      "just now · 28.9 s",
    );
    expect(agentSaid({ ...done, erisThreads: [thread({ phase: "back" })] }, "local:codex")).toBe(
      undefined,
    );
  });

  it("raises the face her thread goes to and shows the bubble on it, which opens the session", async () => {
    const { store, bubble, part, attention } = setup();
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
    expect(part(".agent-float-said-chip")).toBe("답함");
    expect(part(".agent-float-said-meta")).toBe("방금 · 18.8초");
    expect(part(".agent-float-said-line")).toBe("네, 잘 들립니다.");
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

  it("shows what the agent answered a line the talk line sent it, the newer ask winning (ADR 0775)", () => {
    const sent = {
      view: "local:codex",
      line: "test",
      state: "working" as const,
      at: 50,
      runId: "r2",
    };
    const run = (more: Partial<LocalAgentRun>) =>
      ({
        runId: "r2",
        agent: "codex",
        state: "running",
        startedAt: "2026-12-16T00:00:00.000Z",
        ...more,
      }) as LocalAgentRun;
    const s = { erisThreads: [], erisTasks: [], agentSends: [sent], localRuns: [run({})] };
    expect(agentSaid(s, "local:codex"), "while it runs, the work (ADR 0797)").toEqual({
      id: "send:50:working:0",
      state: "working",
      line: "",
      sent: "test",
      since: 50,
      stoppable: true,
    });
    const done = {
      ...s,
      localRuns: [
        run({
          state: "done",
          text: "## Result\nAll 12 passed",
          endedAt: "2026-12-16T00:00:04.200Z",
        }),
      ],
    };
    expect(agentSaid(done, "local:codex")).toEqual({
      id: "send:50",
      state: "done",
      line: "All 12 passed",
      text: "## Result\nAll 12 passed",
      took: 4_200,
    });
    const failed = { ...s, localRuns: [run({ state: "failed", error: "Not logged in" })] };
    expect(agentSaid(failed, "local:codex")).toMatchObject({
      state: "failed",
      line: "Not logged in",
    });
    // An endue agent's line keeps its own end; asking the person reads as a question.
    const asks = {
      view: "endue-agent:a1",
      line: "book",
      state: "asks" as const,
      at: 50,
      said: "Which day?",
    };
    expect(agentSaid({ ...s, agentSends: [asks] }, "endue-agent:a1")).toEqual({
      id: "send:50:asks:0",
      state: "asks",
      line: "Which day?",
    });
    expect(saidChip("ko", { state: "asks" })).toBe("물어봄");
    // Her task to the agent started after the line: her thread's row shows instead.
    const hers = {
      ...done,
      erisThreads: [thread()],
      erisTasks: [{ ...task([row({ state: "done", gist: "Hers" })]), startedAt: 60 }],
    };
    expect(agentSaid(hers, "local:codex")?.line).toBe("Hers");
    expect(agentSaid({ ...hers, agentSends: [{ ...sent, at: 70 }] }, "local:codex")?.line).toBe(
      "All 12 passed",
    );
  });

  it("puts the bubble on the face the line went to, and a press opens it and lets it go", async () => {
    const { shell, store, bubble, part } = setup();
    store.set({
      floats: [{ view: "local:codex" }],
      agentSends: [
        {
          view: "local:codex",
          line: "test",
          state: "working",
          at: 0,
          runId: "r2",
          sessionId: "s-2",
        },
      ],
      localRuns: [
        {
          runId: "r2",
          agent: "codex",
          state: "done",
          text: "Done.",
          startedAt: "2026-12-16T00:00:00.000Z",
          endedAt: "2026-12-16T00:00:01.500Z",
        } as LocalAgentRun,
      ],
    });
    await settle();
    expect(bubble()?.dataset.state).toBe("done");
    expect(part(".agent-float-said-chip")).toBe("답함");
    expect(part(".agent-float-said-meta")).toBe("방금 · 1.5초");
    expect(part(".agent-float-said-line")).toBe("Done.");
    shell.querySelector<HTMLElement>(".agent-float-said-main")?.click();
    await settle();
    expect(store.get().agentSends).toEqual([]);
    expect(
      windowShowing(store.get(), "local:codex"),
      "its screen opens on the session",
    ).toBeDefined();
    expect(bubble()?.hidden).toBe(true);
  });

  it("never reads as a bare failure: one without a reason says that none came", async () => {
    // As on the Mac (12-17): "✕ 실패 · 0.8초" and nothing more.
    expect(saidLine("ko", { id: "x", state: "failed", line: " " })).toBe(
      "이유를 받지 못했어요. 눌러서 대화를 보세요.",
    );
    expect(saidLine("en", { id: "x", state: "failed", line: "Your credits ran out." })).toBe(
      "Your credits ran out.",
    );
    expect(saidLine("en", { id: "x", state: "done", line: "" })).toBe("");
    const { shell, store, part } = setup();
    store.set({
      floats: [{ view: "local:codex" }],
      agentSends: [{ view: "local:codex", line: "hi", state: "failed", at: 0, took: 800 }],
    });
    await settle();
    expect(part(".agent-float-said-chip")).toBe("실패");
    expect(part(".agent-float-said-meta")).toBe("방금 · 0.8초");
    expect(part(".agent-float-said-line")).toBe("이유를 받지 못했어요. 눌러서 대화를 보세요.");
    expect(shell.querySelector<HTMLElement>(".agent-float-said-main")?.title).toBe(
      "이유를 받지 못했어요. 눌러서 대화를 보세요.",
    );
  });

  it("stands left of the face where the desk ends on the right", () => {
    const box = (el: HTMLElement, left: number, width: number) => {
      el.getBoundingClientRect = () => ({ left, right: left + width, width }) as DOMRect;
    };
    const layer = document.createElement("div");
    const float = document.createElement("div");
    const said = document.createElement("button");
    box(layer, 0, 1440);
    Object.defineProperty(said, "offsetWidth", { value: 280 });
    box(float, 200, 96);
    expect(sideOf(layer, float, said)).toBe("right");
    box(float, 1200, 96);
    expect(sideOf(layer, float, said)).toBe("left");
    // Too little room on either side: the right, where it starts.
    box(layer, 0, 500);
    box(float, 200, 96);
    expect(sideOf(layer, float, said)).toBe("right");
  });
});

// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Helper } from "../eris/delegation";
import type { ErisTask } from "../eris/tasks";
import type { ShellCtx } from "./context";
import { emptyState, Store } from "./state";
import { elapsed, mountTaskPanel, TASKS_COMMAND } from "./task-panel";

const tr = (key: string, vars?: Record<string, unknown>) =>
  vars ? `${key} ${JSON.stringify(vars)}` : key;

const task = (key: number, n: number, more: Partial<ErisTask> = {}): ErisTask => ({
  key,
  n,
  line: `request ${key}`,
  spoken: false,
  state: "running",
  startedAt: 0,
  calls: 0,
  turnId: `t${key}`,
  ...more,
});

function mount() {
  const store = new Store(emptyState("en"));
  const root = document.createElement("div");
  const rail = document.createElement("aside");
  rail.className = "rail";
  root.append(rail);
  document.body.append(root);
  let now = 65_000;
  // 2026-12-15 10:00 on this computer's clock.
  const wall = new Date(2026, 11, 15, 10, 0).getTime();
  const stop = vi.fn(async () => true);
  const run = vi.fn(async () => undefined);
  const defined = new Map<string, { run: () => unknown }>();
  const ctx = {
    store,
    tr,
    ticker: { now: () => now },
    wall: () => wall,
    bridge: { brain: { stop } },
    runtime: {
      commands: {
        run,
        list: () => [],
        define: (id: string, command: { run: () => unknown }) => {
          defined.set(id, command);
          return () => defined.delete(id);
        },
      },
    },
  } as unknown as ShellCtx;
  const dispose = mountTaskPanel(root, ctx);
  const q = <T extends HTMLElement>(s: string) => root.querySelector<T>(s);
  return { root, store, stop, run, defined, dispose, q, at: (ms: number) => (now = ms) };
}

describe("Eris's task panel (ADR 0729)", () => {
  let rig: ReturnType<typeof mount>;
  afterEach(() => {
    rig.dispose();
    rig.root.remove();
  });

  it("puts a button over the rail with how many tasks are at work", () => {
    rig = mount();
    const button = rig.q<HTMLButtonElement>(".task-dock-button");
    expect(button?.getAttribute("aria-label")).toBe("taskPanelOpen");
    expect(rig.q(".task-dock-count")).toBeNull();
    const helper = {
      id: "batch-1-1",
      name: "Codex",
      task: "Run the tests",
      state: "running",
      text: "",
    };
    rig.store.set({
      erisTasks: [task(1, 1), task(2, 2, { state: "waiting" }), task(3, 0, { state: "done" })],
      helpers: [helper as Helper],
    });
    expect(rig.q(".task-dock-count")?.textContent).toBe("3");
    expect(button?.dataset.tone).toBe("warning");
  });

  it("keeps its place over the rail as the rail's tiles arrive", () => {
    // The rail is centred on its middle and grows when a tile arrives after the desk is up.
    const observed: Array<() => void> = [];
    vi.stubGlobal(
      "ResizeObserver",
      class {
        constructor(private readonly changed: () => void) {}
        observe() {
          observed.push(this.changed);
        }
        disconnect() {}
      },
    );
    rig = mount();
    const rail = rig.q<HTMLElement>(".rail") as HTMLElement;
    const dock = rig.q<HTMLElement>(".task-dock") as HTMLElement;
    let height = 222;
    Object.defineProperty(rail, "offsetTop", { get: () => 450 });
    Object.defineProperty(rail, "offsetHeight", { get: () => height });
    for (const changed of observed) changed();
    expect(dock.style.top).toBe("331px");
    height = 270;
    for (const changed of observed) changed();
    expect(dock.style.top).toBe("307px");
    vi.unstubAllGlobals();
  });

  it("slides out on a press, and the rail moves over for it", () => {
    rig = mount();
    expect(rig.root.dataset.taskPanel).toBe("closed");
    expect(rig.q(".task-panel")?.hidden).toBe(true);
    rig.q<HTMLButtonElement>(".task-dock-button")?.click();
    expect(rig.store.get().taskPanel).toBe(true);
    expect(rig.root.dataset.taskPanel).toBe("open");
    expect(rig.q(".task-panel")?.classList.contains("is-open")).toBe(true);
    expect(rig.q(".task-panel")?.hidden).toBe(false);
    expect(rig.q(".task-dock-button")?.getAttribute("aria-expanded")).toBe("true");
    // Escape in the panel puts it away; so does its command.
    rig.q(".task-panel")?.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    expect(rig.store.get().taskPanel).toBe(false);
    rig.defined.get(TASKS_COMMAND)?.run();
    expect(rig.store.get().taskPanel).toBe(true);
  });

  it("lists what waits for the person first, then what is at work, then what ended", () => {
    rig = mount();
    rig.store.set({
      taskPanel: true,
      erisTasks: [
        task(1, 1, { now: "Mail · Latest mail", calls: 1, startedAt: 0 }),
        task(2, 2, { state: "waiting" }),
        task(3, 0, { state: "done", answer: "Three moved.", endedAt: 4000 }),
      ],
    });
    const groups = [...rig.root.querySelectorAll(".task-group")].map((g) => g.textContent);
    expect(groups).toEqual(["taskWaitingGroup · 1", "taskRunningGroup · 1", "taskEndedGroup · 1"]);
    const rows = [...rig.root.querySelectorAll<HTMLElement>(".task-row")];
    expect(rows.map((r) => r.dataset.task)).toEqual(["2", "1", "3"]);
    expect(rows[1]?.querySelector(".task-now")?.textContent).toBe("Mail · Latest mail");
    expect(rows[1]?.querySelector(".task-time")?.textContent).toBe("1:05");
    expect(rows[2]?.querySelector(".task-now")?.textContent).toBe("Three moved.");
    expect(rows[2]?.querySelector(".task-acts")).toBeNull();
  });

  it("unfolds a task at work to where it went, how far along and the work it handed off", () => {
    rig = mount();
    const steps = [
      {
        key: "app:example.calendar",
        kind: "app",
        name: "Calendar",
        state: "done",
        calls: 2,
        took: 1200,
        title: "List events",
      },
      {
        key: "app:example.mail",
        kind: "app",
        name: "Mail",
        state: "needs",
        calls: 1,
        title: "Send mail",
      },
    ] as ErisTask["steps"];
    const helper = {
      id: "b1-1",
      batch: "b1",
      name: "Codex",
      task: "Run the tests",
      state: "running",
      text: "",
    };
    rig.store.set({
      taskPanel: true,
      erisTasks: [
        task(1, 1, { state: "waiting", steps, batches: ["b1"], plan: { total: 4, done: 1 } }),
      ],
      helpers: [helper as Helper],
    });
    const row = rig.q<HTMLElement>('[data-task="1"]') as HTMLElement;
    expect(row.dataset.open).toBe("true");
    expect(row.querySelector(".task-head")?.getAttribute("aria-expanded")).toBe("true");
    expect(row.querySelector(".task-now")?.textContent).toContain("Mail · Send mail");
    expect(row.querySelector<HTMLProgressElement>(".task-progress")?.value).toBe(25);
    const said = [...row.querySelectorAll(".task-steps .task-step")].map((li) => li.textContent);
    expect(said[0]).toContain("Calendar");
    expect(said[0]).toContain("List events");
    expect(said[1]).toContain("Mail");
    // The handed task is under the one that handed it, not a group of its own.
    expect(said[2]).toContain("Codex");
    expect(rig.q('[data-group="handed"]')).toBeNull();
    // A step that waits has her ask it again.
    rig.q<HTMLButtonElement>('[data-key="task-review-1"]')?.click();
    expect(rig.run).toHaveBeenCalledWith("desk.eris.ask-now");
  });

  it("folds an ended task until it is pressed, and a group by its title", () => {
    rig = mount();
    const checked = [{ part: "The weather for Seoul", state: "met" as const }];
    rig.store.set({
      taskPanel: true,
      erisTasks: [
        task(3, 0, {
          state: "done",
          answer: "Cloudy.",
          reply: "Cloudy. 6 degrees.",
          checked,
          endedAt: 4000,
        }),
      ],
    });
    expect(rig.q('[data-task="3"]')?.getAttribute("data-open")).toBe("false");
    expect(rig.q(".task-reply")).toBeNull();
    rig.q<HTMLButtonElement>('[data-key="task-toggle-3"]')?.click();
    expect(rig.q('[data-task="3"]')?.getAttribute("data-open")).toBe("true");
    expect(rig.q(".task-reply")?.textContent).toBe("Cloudy. 6 degrees.");
    expect(rig.q(".task-part-title")?.textContent).toContain("1/1");
    rig.q<HTMLButtonElement>('[data-group="ended"]')?.click();
    expect(rig.q('[data-task="3"]')).toBeNull();
    expect(rig.q('[data-group="ended"]')?.getAttribute("aria-expanded")).toBe("false");
  });

  it("stops one task by its button, and a handed task by the delegation's stop", async () => {
    rig = mount();
    const helper = {
      id: "batch-1-1",
      name: "Codex",
      task: "Run the tests",
      state: "running",
      text: "",
    };
    rig.store.set({
      taskPanel: true,
      erisTasks: [task(1, 1), task(2, 2)],
      helpers: [helper as Helper],
    });
    rig.q<HTMLButtonElement>('[data-key="task-stop-2"]')?.click();
    await Promise.resolve();
    expect(rig.stop).toHaveBeenCalledWith("t2");
    expect(rig.stop).toHaveBeenCalledTimes(1);
    rig.q<HTMLButtonElement>('[data-key="helper-stop-batch-1-1"]')?.click();
    expect(rig.run).toHaveBeenCalledWith("desk.eris.stop-task", { id: "batch-1-1" });
  });

  it("shows which program took handed work and the session it continues, and unfolds to why and its baton (ADR 0763)", () => {
    rig = mount();
    const helper: Helper = {
      id: "b1-2",
      batch: "b1",
      source: "local",
      agent: "claude",
      name: "Claude Code",
      task: "Build the export button",
      state: "running",
      text: "",
      session: "s-old",
      sessionId: "s-old",
      sessionTitle: "Export button",
      sessionAt: new Date(2026, 11, 14, 22, 40).toISOString(),
      why: "Its session holds the export work.",
      baton: "From Codex (task b1-1):\n- Done: planned it",
    };
    const plain: Helper = {
      id: "b1-1",
      batch: "b1",
      source: "endue",
      agent: "agent-1",
      name: "Reviewer",
      task: "Review",
      state: "done",
      text: "Fine.",
    };
    rig.store.set({
      taskPanel: true,
      erisTasks: [task(1, 1, { batches: ["b1"] })],
      helpers: [helper, plain],
    });
    const row = () => rig.q<HTMLElement>('[data-handed="b1-2"]') as HTMLElement;
    expect(row().dataset.helper).toBe("b1-2");
    expect(row().querySelector(".task-step-name svg")).not.toBeNull();
    expect(row().querySelector(".task-step-name")?.textContent).toBe("Claude Code");
    const session = row().querySelector<HTMLElement>(".task-handed-session");
    expect(session?.textContent).toContain("taskSession");
    expect(session?.textContent).toContain("taskWhenYesterday");
    expect(session?.title).toBe("Export button");
    // Folded at first; a task with nothing more to say does not unfold.
    expect(row().dataset.open).toBe("false");
    expect(row().querySelector(".task-handed-more")).toBeNull();
    expect(rig.q('[data-handed="b1-1"] .task-handed-head')).toBeNull();
    rig.q<HTMLButtonElement>('[data-key="handed-more-b1-2"]')?.click();
    expect(row().dataset.open).toBe("true");
    const more = row().querySelector(".task-handed-more");
    expect(more?.textContent).toContain("Its session holds the export work.");
    expect(more?.textContent).toContain('taskSessionNamed {"title":"Export button"}');
    expect(more?.querySelector(".task-baton")?.textContent).toBe(
      "From Codex (task b1-1):\n- Done: planned it",
    );
    rig.q<HTMLButtonElement>('[data-key="handed-session-b1-2"]')?.click();
    expect(rig.run).toHaveBeenCalledWith("desk.agents.open", { agent: "claude", session: "s-old" });
    rig.q<HTMLButtonElement>('[data-key="handed-more-b1-2"]')?.click();
    expect(row().querySelector(".task-handed-more")).toBeNull();
  });

  it("lists a follow-up and work handed over right under the task they follow (ADR 0764)", () => {
    rig = mount();
    const base = { source: "local", task: "Build it", text: "" } as const;
    const first: Helper = {
      ...base,
      id: "b1-1",
      batch: "b1",
      agent: "claude",
      name: "Claude Code",
      state: "stopped",
    };
    const other: Helper = {
      ...base,
      id: "b1-2",
      batch: "b1",
      agent: "codex",
      name: "Codex",
      state: "done",
    };
    const more: Helper = {
      ...base,
      id: "b2-1",
      batch: "b2",
      agent: "claude",
      name: "Claude Code",
      task: "And the docs",
      state: "stopped",
      follows: { task: "b1-1", how: "add" },
    };
    const moved: Helper = {
      ...base,
      id: "b3-1",
      batch: "b3",
      agent: "codex",
      name: "Codex",
      state: "running",
      follows: { task: "b1-1", how: "hand" },
    };
    rig.store.set({
      taskPanel: true,
      erisTasks: [task(1, 1, { batches: ["b1"] })],
      // Newest first, as the store keeps them.
      helpers: [moved, more, first, other],
    });
    const ids = [...rig.root.querySelectorAll<HTMLElement>("[data-handed]")].map(
      (li) => li.dataset.handed,
    );
    expect(ids).toEqual(["b1-1", "b2-1", "b3-1", "b1-2"]);
    expect(rig.q('[data-handed="b2-1"]')?.dataset.follows).toBe("add");
    expect(rig.q('[data-handed="b2-1"] .task-handed-link')?.textContent).toBe("taskFollowUp");
    expect(rig.q('[data-handed="b3-1"] .task-handed-link')?.textContent).toBe(
      'taskHandedFrom {"name":"Claude Code"}',
    );
    // Listed under its task, it has no row of its own among the loose ones.
    expect(rig.q(".task-loose")).toBeNull();
  });

  it("says what belongs there when nothing is at work", () => {
    rig = mount();
    rig.store.set({ taskPanel: true });
    expect(rig.q(".task-empty")?.textContent).toBe("taskEmpty");
    expect(elapsed(125_400)).toBe("2:05");
  });
});

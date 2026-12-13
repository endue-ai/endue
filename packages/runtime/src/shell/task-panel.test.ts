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
  const stop = vi.fn(async () => true);
  const run = vi.fn(async () => undefined);
  const defined = new Map<string, { run: () => unknown }>();
  const ctx = {
    store,
    tr,
    ticker: { now: () => now },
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
    const helper = { id: "batch-1-1", name: "Codex", task: "Run the tests", state: "running" };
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
        task(1, 1, { now: "Mail · Latest mail", startedAt: 0 }),
        task(2, 2, { state: "waiting" }),
        task(3, 0, { state: "done", answer: "Three moved.", endedAt: 4000 }),
      ],
    });
    const groups = [...rig.root.querySelectorAll(".task-group")].map((g) => g.textContent);
    expect(groups).toEqual(["taskWaitingGroup", "taskRunningGroup", "taskEndedGroup"]);
    const rows = [...rig.root.querySelectorAll<HTMLElement>(".task-row")];
    expect(rows.map((r) => r.dataset.task)).toEqual(["2", "1", "3"]);
    expect(rows[1]?.querySelector(".task-now")?.textContent).toBe("Mail · Latest mail");
    expect(rows[1]?.querySelector(".task-time")?.textContent).toBe("1:05");
    expect(rows[2]?.querySelector(".task-now")?.textContent).toBe("Three moved.");
    expect(rows[2]?.querySelector("button")).toBeNull();
  });

  it("stops one task by its button, and a handed task by the delegation's stop", async () => {
    rig = mount();
    const helper = { id: "batch-1-1", name: "Codex", task: "Run the tests", state: "running" };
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

  it("says what belongs there when nothing is at work", () => {
    rig = mount();
    rig.store.set({ taskPanel: true });
    expect(rig.q(".task-empty")?.textContent).toBe("taskEmpty");
    expect(elapsed(125_400)).toBe("2:05");
  });
});

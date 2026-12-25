// @vitest-environment jsdom
// The task panel's side of Eris's threads (ADR 0767): pointing at a task, a step or handed work
// lights its threads; a thread pressed on the desk opens the panel there, marked for a moment.
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Helper } from "../eris/delegation";
import type { ErisTask } from "../eris/tasks";
import type { ShellCtx } from "./context";
import { emptyState, Store } from "./state";
import { mountTaskPanel } from "./task-panel";
import { pickAt, rowFor } from "./task-threads";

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
  /** What the ticker runs later, run by the test. */
  const later = new Set<() => void>();
  const ctx = {
    store,
    tr: (key: string) => key,
    ticker: {
      now: () => 65_000,
      after: (_ms: number, run: () => void) => {
        later.add(run);
        return () => later.delete(run);
      },
    },
    wall: () => 0,
    bridge: { brain: { stop: vi.fn() } },
    runtime: { commands: { run: vi.fn(), list: () => [], define: () => () => {} } },
  } as unknown as ShellCtx;
  const dispose = mountTaskPanel(root, ctx);
  const q = <T extends HTMLElement>(s: string) => root.querySelector<T>(s);
  const runLater = () => {
    for (const run of [...later]) {
      later.delete(run);
      run();
    }
  };
  return { root, store, dispose, q, runLater };
}

describe("the task panel and her threads (ADR 0767)", () => {
  let rig: ReturnType<typeof mount>;
  afterEach(() => {
    rig.dispose();
    rig.root.remove();
  });

  it("lights the threads of what is pointed at, and opens at a thread pressed on the desk", () => {
    rig = mount();
    const steps = [
      { key: "app:example.mail", kind: "app", name: "Mail", state: "done", calls: 1 },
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
        task(1, 1, { steps, batches: ["b1"] }),
        task(3, 0, { state: "done", steps, endedAt: 4000 }),
      ],
      helpers: [helper as Helper],
    });
    const lit = () => rig.store.get().erisThreadLit;
    const over = (selector: string) =>
      rig.q(selector)?.dispatchEvent(new MouseEvent("pointerover", { bubbles: true }));
    over('[data-task="1"] .task-head');
    expect(lit()).toEqual({ task: 1 });
    rig.q<HTMLButtonElement>('[data-key="task-toggle-1"]')?.click();
    over('[data-task="1"] [data-row="app:example.mail"] .task-step-main');
    expect(lit()).toEqual({ task: 1, place: "app:example.mail" });
    over('[data-helper="b1-1"]');
    expect(lit()).toEqual({ task: 1, helper: "b1-1" });
    over(".task-panel-head");
    expect(lit()).toBeNull();
    over('[data-task="1"] .task-head');
    rig.q(".task-panel")?.dispatchEvent(new MouseEvent("pointerleave"));
    expect(lit()).toBeNull();
    // A thread of the ended task, folded, pressed on the desk: it unfolds at that step, marked.
    const step = () => rig.q('[data-task="3"] [data-row="app:example.mail"]');
    expect(rig.q('[data-task="3"]')?.getAttribute("data-open")).toBe("false");
    rig.store.set({ erisThreadPicked: { task: 3, place: "app:example.mail", n: 1 } });
    expect(rig.q('[data-task="3"]')?.getAttribute("data-open")).toBe("true");
    expect(step()?.hasAttribute("data-picked")).toBe(true);
    // Drawn again, it stays marked for a moment, then not.
    rig.store.set({ lang: "ko" });
    expect(step()?.hasAttribute("data-picked")).toBe(true);
    rig.runLater();
    expect(step()?.hasAttribute("data-picked")).toBe(false);
    // Pressed again while open, it stays open; a folded group opens for it.
    rig.q<HTMLButtonElement>('[data-group="ended"]')?.click();
    expect(rig.q('[data-task="3"]')).toBeNull();
    rig.store.set({ erisThreadPicked: { task: 3, place: "app:example.mail", n: 2 } });
    expect(rig.q('[data-task="3"]')?.getAttribute("data-open")).toBe("true");
    // Put away, the panel points at nothing.
    over('[data-task="1"] .task-head');
    rig.store.set({ taskPanel: false });
    expect(lit()).toBeNull();
  });

  it("names what an element points at, and finds the row a pick opens to", () => {
    rig = mount();
    expect(pickAt(null)).toBeNull();
    expect(pickAt(rig.root)).toBeNull();
    const helper = { id: "b9-1", batch: "b9", name: "Codex", task: "Tests", state: "running" };
    rig.store.set({ taskPanel: true, helpers: [{ ...helper, text: "" } as Helper] });
    const loose = rig.q('[data-helper="b9-1"]');
    expect(pickAt(loose)).toEqual({ helper: "b9-1" });
    expect(rowFor(rig.root, { helper: "b9-1" })).toBe(loose);
    expect(rowFor(rig.root, { task: 4 })).toBeNull();
  });
});

// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Helper } from "../eris/delegation";
import type { ErisTask } from "../eris/tasks";
import { elapsed, TASKS_COMMAND } from "./task-panel";
import { mount, task } from "./task-panel-fixtures";

describe("Eris's task panel (ADR 0729)", () => {
  let rig: ReturnType<typeof mount>;
  afterEach(() => {
    rig.dispose();
    rig.root.remove();
  });

  it("puts a button over the rail with how many tasks wait for the person, else are at work", () => {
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
    // What waits for the person is what it counts, in the warning tone; else what is at work.
    expect(rig.q(".task-dock-count")?.textContent).toBe("1");
    expect(rig.q<HTMLElement>(".task-dock-count")?.dataset.tone).toBe("warning");
    expect(button?.dataset.tone).toBe("warning");
    rig.store.set({ erisTasks: [task(1, 1), task(3, 0, { state: "done" })] });
    expect(rig.q(".task-dock-count")?.textContent).toBe("2");
    expect(rig.q<HTMLElement>(".task-dock-count")?.dataset.tone).toBeUndefined();
    expect(button?.dataset.tone).toBeUndefined();
  });

  it("keeps its place over the rail as the rail's tiles arrive", () => {
    // The rail is centred on its middle and grows when a tile arrives after the desk is up.
    const observed: Array<() => void> = [];
    vi.stubGlobal(
      "ResizeObserver",
      class {
        constructor(private readonly changed: (entries: unknown[]) => void) {}
        observe() {
          observed.push(() => this.changed([]));
        }
        unobserve() {}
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
    expect(rows.map((r) => r.dataset.listed)).toEqual(["waiting", "running", "ended"]);
    // On the time line: when it began, its state, its number and what it does, how long and a word.
    const at = (r: HTMLElement | undefined, s: string) => r?.querySelector(s)?.textContent;
    expect(at(rows[1], ".task-at")).toBe("09:58");
    expect(rows[1]?.querySelector<HTMLElement>(".task-status")?.dataset.status).toBe("running");
    expect(at(rows[1], ".task-num")).toBe('taskNumber {"n":1} · ');
    expect(at(rows[1], ".task-now-text")).toBe("Mail · Latest mail");
    expect(at(rows[1], ".task-took")).toBe("1:05");
    expect(at(rows[1], ".task-time-word")).toBe("taskWorkingFor");
    expect(at(rows[0], ".task-time-word")).toBe("taskWaitingFor");
    expect(rows[0]?.querySelector<HTMLElement>(".task-status")?.dataset.status).toBe("waiting");
    expect(at(rows[2], ".task-now")).toBe("Three moved.");
    expect(at(rows[2], ".task-took")).toBe("0:04");
    expect(at(rows[2], ".task-time-word")).toBe("taskTook");
    expect(rows[2]?.querySelector<HTMLElement>(".task-status")?.dataset.status).toBe("done");
    // Each is one line until pressed: Stop and Answer come with how it goes.
    expect(rows.map((r) => r.dataset.open)).toEqual(["false", "false", "false"]);
    expect(rig.q(".task-acts")).toBeNull();
    expect(at(rig.root, ".task-panel-count")).toBe('taskHeadWaiting {"n":1} · taskCount {"n":1}');
  });

  it("lists a task whose handed work waits for the person's yes with what waits, its agent marked", () => {
    rig = mount();
    const waits = {
      id: "b1-1",
      batch: "b1",
      source: "local",
      agent: "claude",
      name: "Claude Code",
      task: "Fix the tests",
      state: "queued",
      waiting: "approval",
      text: "",
    } as Helper;
    const steps = [
      { key: "app:example.git", kind: "app", name: "Git", state: "done", calls: 1 },
    ] as ErisTask["steps"];
    rig.store.set({
      taskPanel: true,
      erisTasks: [task(5, 5, { steps, batches: ["b1"] })],
      helpers: [waits],
    });
    expect(rig.q<HTMLElement>('[data-task="5"]')?.dataset.listed).toBe("waiting");
    expect(rig.q(".task-now")?.getAttribute("data-tone")).toBe("warning");
    const icons = [...rig.root.querySelectorAll<HTMLElement>(".task-icon")];
    expect(icons.map((i) => i.title)).toEqual(["Git", "Claude Code"]);
    expect(icons[1]?.dataset.tone).toBe("warning");
    expect(icons[1]?.querySelector("svg[data-mark='claude']")).not.toBeNull();
    expect(rig.q(".task-dock-count")?.textContent).toBe("1");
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
    expect(rig.q('[data-task="1"]')?.getAttribute("data-open")).toBe("false");
    rig.q<HTMLButtonElement>('[data-key="task-toggle-1"]')?.click();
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
    expect(rig.q('[data-key="task-stop-2"]')).toBeNull();
    rig.q<HTMLButtonElement>('[data-key="task-toggle-2"]')?.click();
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

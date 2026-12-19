// @vitest-environment jsdom
// The task panel's handed work: which program took it and the session it continues (ADR 0763), and
// follow-ups and hand-overs listed under the task they follow (ADR 0764).
import { afterEach, describe, expect, it } from "vitest";
import type { Helper } from "../eris/delegation";
import { mount, task } from "./task-panel-fixtures";

describe("Eris's task panel: handed work", () => {
  let rig: ReturnType<typeof mount>;
  afterEach(() => {
    rig.dispose();
    rig.root.remove();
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
    rig.q<HTMLButtonElement>('[data-key="task-toggle-1"]')?.click();
    const row = () => rig.q<HTMLElement>('[data-handed="b1-2"]') as HTMLElement;
    expect(row().dataset.helper).toBe("b1-2");
    expect(row().querySelector(".task-step-name svg")).not.toBeNull();
    expect(row().querySelector(".task-step-name")?.textContent).toBe("Claude Code");
    // A long name ends in an ellipsis on its label and reads whole on hover.
    expect(row().querySelector(".task-step-name .task-step-label")?.textContent).toBe(
      "Claude Code",
    );
    expect(row().querySelector<HTMLElement>(".task-step-name")?.title).toBe("Claude Code");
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
    rig.q<HTMLButtonElement>('[data-key="task-toggle-1"]')?.click();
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
});

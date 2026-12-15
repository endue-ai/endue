// @vitest-environment jsdom
// A handed task's row in the task panel says what it waits for before it starts (JN-04): its turn,
// or the person's yes on its baton or to change files, with the warning dot.
import { describe, expect, it } from "vitest";
import type { Helper } from "../eris/delegation";
import type { ShellCtx } from "./context";
import { emptyState, Store } from "./state";
import { handedRow } from "./task-handed";
import type { RowParts } from "./task-row";

const store = new Store({
  ...emptyState("en"),
  localSteps: { "run-1": { tool: "Edit", detail: "src/notify-group.ts" } },
});
const parts = {
  ctx: { store } as unknown as ShellCtx,
  lang: "en",
  tr: (key: string) => key,
  now: 0,
  helpers: [],
  unfolded: () => false,
  fold: () => undefined,
  answer: () => undefined,
  wall: 0,
  handedOpen: () => false,
  flipHanded: () => undefined,
} as RowParts;

const row = (more: Partial<Helper>) =>
  handedRow(parts, {
    id: "b1-2",
    batch: "b1",
    source: "local",
    agent: "codex",
    name: "Codex",
    task: "Review the grouping",
    state: "queued",
    text: "",
    ...more,
  }) as HTMLElement;

const said = (li: HTMLElement) => li.querySelector(".task-step-say")?.textContent;
const markOf = (li: HTMLElement) => li.querySelector<HTMLElement>(".task-mark")?.dataset.state;

describe("a handed task that waits to start", () => {
  it("says which wait it is, with the warning dot while it waits for the person", () => {
    const turn = row({ waiting: "turn" });
    expect(said(turn)).toBe("Waiting its turn · Review the grouping");
    expect(turn.dataset.waiting).toBe("turn");
    expect(markOf(turn)).toBe("queued");
    const baton = row({ waiting: "baton" });
    expect(said(baton)).toBe("Waiting for your yes on the baton · Review the grouping");
    expect(markOf(baton)).toBe("needs");
    const approval = row({ waiting: "approval" });
    expect(said(approval)).toBe("Waiting for your approval to change files · Review the grouping");
    expect(markOf(approval)).toBe("needs");
  });

  it("says nothing of a wait once it runs, and a queued task with no wait is at work", () => {
    const runs = row({ state: "running", waiting: "approval" });
    expect(said(runs)).toBe("Working · Review the grouping");
    expect(runs.dataset.waiting).toBeUndefined();
    expect(markOf(row({}))).toBe("working");
  });

  it("says what its agent does now, from its run's last step (JN-02)", () => {
    const now = row({ state: "running", runId: "run-1" });
    expect(now.querySelector(".task-handed-now")?.textContent).toBe("Editing notify-group.ts");
    expect(row({ state: "running" }).querySelector(".task-handed-now")).toBeNull();
  });
});

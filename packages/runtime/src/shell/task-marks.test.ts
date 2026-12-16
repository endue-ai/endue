// @vitest-environment jsdom
// A task's head marks in the task panel (ADR 0769): its state on the time line, the icons of where it
// went (one a place, the one that waits or failed wins, at most four) and whether its time moves.
import { describe, expect, it } from "vitest";
import type { Helper } from "../eris/delegation";
import type { ErisTask } from "../eris/tasks";
import type { Row } from "../eris/turn-model";
import { PLACES_MAX, placeIcons, statusMark, ticking } from "./task-marks";

const task = (more: Partial<ErisTask> = {}): ErisTask => ({
  key: 1,
  n: 1,
  line: "Send the notes",
  spoken: true,
  state: "running",
  startedAt: 0,
  calls: 0,
  ...more,
});

const app = (provider: string, state: Row["state"] = "done") =>
  ({
    key: `app:${provider}`,
    kind: "app",
    name: provider,
    state,
    title: "",
    calls: 1,
  }) as unknown as Row;

const helper = (more: Partial<Helper> = {}): Helper => ({
  id: "b1-1",
  batch: "b1",
  source: "local",
  agent: "claude",
  name: "Claude Code",
  task: "Fix the tests",
  state: "running",
  text: "",
  ...more,
});

const statusOf = (t: ErisTask, group: Parameters<typeof statusMark>[1]) =>
  (statusMark(t, group) as HTMLElement).dataset.status;

describe("statusMark", () => {
  it("names the group while open and how it ended once ended", () => {
    expect(statusOf(task(), "waiting")).toBe("waiting");
    expect(statusOf(task(), "handed")).toBe("handed");
    expect(statusOf(task({ state: "failed" }), "ended")).toBe("failed");
    expect(statusOf(task({ state: "stopped" }), "ended")).toBe("stopped");
    expect(statusOf(task({ state: "done" }), "ended")).toBe("done");
  });

  it("carries the star while she is at it", () => {
    const mark = statusMark(task(), "running") as HTMLElement;
    expect(mark.dataset.status).toBe("running");
    expect(mark.querySelector('.task-mark[data-state="working"]')).not.toBeNull();
  });
});

describe("placeIcons", () => {
  const icons = (t: ErisTask, handed: Helper[] = []) => [
    ...((placeIcons(t, handed) as HTMLElement | null)?.querySelectorAll<HTMLElement>(
      ".task-icon",
    ) ?? []),
  ];

  it("shows nothing for a task that went nowhere", () => {
    expect(placeIcons(task(), [])).toBeNull();
  });

  it("shows one icon a place, toned when it waits or failed", () => {
    const shown = icons(
      task({ steps: [app("desk"), app("endue.mail", "needs"), app("endue.git", "failed")] }),
    );
    expect(shown.map((i) => i.title)).toEqual(["desk", "endue.mail", "endue.git"]);
    expect(shown.map((i) => i.dataset.tone ?? "")).toEqual(["", "warning", "danger"]);
  });

  it("lets the handed run that asks the person tone its agent's icon", () => {
    const shown = icons(task(), [
      helper({ id: "a" }),
      helper({ id: "b", state: "queued", waiting: "approval" }),
    ]);
    expect(shown).toHaveLength(1);
    expect(shown[0]?.dataset.tone).toBe("warning");
  });

  it(`keeps at most ${PLACES_MAX}`, () => {
    const steps = ["a", "b", "c", "d", "e", "f"].map((p) => app(p));
    expect(icons(task({ steps }))).toHaveLength(PLACES_MAX);
  });
});

describe("ticking", () => {
  it("moves while open or while its handed work runs or asks", () => {
    expect(ticking(task(), [])).toBe(true);
    expect(ticking(task({ state: "done" }), [])).toBe(false);
    expect(ticking(task({ state: "done" }), [helper()])).toBe(true);
    expect(ticking(task({ state: "done" }), [helper({ state: "done" })])).toBe(false);
  });
});

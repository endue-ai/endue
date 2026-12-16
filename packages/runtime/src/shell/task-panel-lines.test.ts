// @vitest-environment jsdom
// The task panel's lines of work (ADR 0779): a task and the tasks that follow it are one entry,
// listed where its most pressing task would be; each that follows says so, and one that waits its
// turn is an empty ring with "queued", not the star.
import { afterEach, describe, expect, it } from "vitest";
import { mount, task } from "./task-panel-fixtures";

describe("Eris's task panel: lines of work", () => {
  let rig: ReturnType<typeof mount>;
  afterEach(() => {
    rig.dispose();
    rig.root.remove();
  });

  const rows = () =>
    [...rig.root.querySelectorAll<HTMLElement>(".task-row")].map((r) => ({
      key: r.dataset.task,
      listed: r.dataset.listed,
      next: r.dataset.next,
      status: r.querySelector<HTMLElement>(".task-status")?.dataset.status,
    }));

  it("lists a line as one entry, the tasks that follow under its first", () => {
    rig = mount();
    rig.store.set({
      taskPanel: true,
      erisTasks: [
        task(1, 1, { line: "Tidy my inbox" }),
        task(2, 2, { line: "Close the windows" }),
        task(3, 1, { line: "Then summarise it", follows: 1 }),
      ],
    });
    expect(rows()).toEqual([
      { key: "1", listed: "running", next: undefined, status: "running" },
      { key: "3", listed: "running", next: "queued", status: "queued" },
      { key: "2", listed: "running", next: undefined, status: "running" },
    ]);
    const next = rig.q('.task-row[data-task="3"]');
    expect(next?.querySelector(".task-next-chip")?.textContent).toBe("taskFollows");
    expect(next?.querySelector(".task-now-text")?.textContent).toBe("taskQueuedText");
    expect(next?.querySelector(".task-time-word")?.textContent).toBe("taskQueuedFor");
    // One line is one task at work in the count.
    expect(rig.q(".task-dock-count")?.textContent).toBe("2");
  });

  it("keeps a line at work while its first task ended and the next runs", () => {
    rig = mount();
    rig.store.set({
      taskPanel: true,
      erisTasks: [
        task(1, 1, { line: "Tidy my inbox", state: "done" }),
        task(2, 1, { line: "Then summarise it", follows: 1 }),
      ],
    });
    expect(rows()).toEqual([
      { key: "1", listed: "ended", next: undefined, status: "done" },
      { key: "2", listed: "running", next: "on", status: "running" },
    ]);
    expect(rig.q('[data-group="running"]')).not.toBeNull();
    expect(rig.q('[data-group="ended"]')).toBeNull();
  });
});

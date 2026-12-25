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

  it("shows a split request at work, its parts by name and the sum that waits (ADR 0781)", () => {
    rig = mount();
    rig.store.set({
      taskPanel: true,
      erisTasks: [
        task(1, 2, { line: "Tidy three folders", state: "done", parts: 2 }),
        task(2, 2, { line: "Documents", part: { of: 1, i: 1 }, state: "done" }),
        task(3, 2, { line: "Downloads", part: { of: 1, i: 2 } }),
        task(4, 2, { line: "Sum up the parts", follows: 1, sums: true, turnId: undefined }),
      ],
    });
    expect(rows()).toEqual([
      { key: "1", listed: "running", next: undefined, status: "running" },
      { key: "2", listed: "ended", next: "part", status: "done" },
      { key: "3", listed: "running", next: "part", status: "running" },
      { key: "4", listed: "running", next: "queued", status: "queued" },
    ]);
    const head = rig.q('.task-row[data-task="1"]');
    expect(head?.querySelector(".task-now-text")?.textContent).toBe(
      `taskSplitText ${JSON.stringify({ count: 2, ended: 1 })}`,
    );
    expect(rig.q('.task-row[data-task="3"] .task-part-chip')?.textContent).toBe("2-2");
    const sum = rig.q('.task-row[data-task="4"]');
    expect(sum?.querySelector(".task-next-chip")?.textContent).toBe("taskFollows");
    expect(sum?.querySelector(".task-now-text")?.textContent).toBe("taskSumQueuedText");
    // One line is one task at work.
    expect(rig.q(".task-dock-count")?.textContent).toBe("1");
  });
});

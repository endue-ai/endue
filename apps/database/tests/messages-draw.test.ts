// @vitest-environment jsdom
// The Messages tab as a run says more (ui/message-line.js, ui/session/): a draw makes the elements
// of the lines that came, the list keeps its place, a very long notice is taken, and what a session
// heard after LISTEN is made a result once.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { liveShown, notificationsTab } from "../ui/session/listen-tabs.js";
import { createRaised, LIVE } from "../ui/session/raised.js";
import { createGrid } from "../ui/view-grid.js";

const host = () => document.getElementById("result") as HTMLElement;
const list = () => host().querySelector(".messages") as HTMLElement;
const texts = () => [...list().children].map((li) => li.textContent);
const context = { edit: null, server: false, key: "result:c-pg:1:0" };

beforeEach(() => {
  document.body.innerHTML = `<div id="results"><div id="result"></div></div>`;
});

describe("the Messages tab", () => {
  it("makes elements for the lines that came, and keeps the list and where it is", () => {
    const grid = createGrid(document, host(), () => undefined);
    const raised = createRaised();
    const draw = (fresh: boolean) => {
      const run = raised.model("console:a");
      if (run) grid.render(liveShown(run).tabs[0] ?? null, fresh, context);
    };
    raised.start("console:a");
    raised.add(
      "console:a",
      Array.from({ length: LIVE }, (_, i) => `line ${i}`),
    );
    draw(true);
    expect(texts()).toHaveLength(LIVE);
    const shown = list();
    const made = vi.spyOn(document, "createElement");
    raised.add("console:a", ["one more", "and another"]);
    draw(false);
    // The two lines, the count of those left out and the filters' strip.
    expect(made.mock.calls.length).toBeLessThanOrEqual(4);
    expect(list()).toBe(shown);
    expect(texts()).toHaveLength(LIVE + 1);
    expect(texts()[0]).toMatch(/^2 earlier lines/u);
    expect(texts().slice(1, 2)).toEqual(["line 2"]);
    expect(texts().slice(-3)).toEqual([`line ${LIVE - 1}`, "one more", "and another"]);
    made.mockRestore();
    // Another run's list starts at its top.
    draw(true);
    expect(list()).not.toBe(shown);
    expect(texts()).toHaveLength(LIVE + 1);
  });

  it("takes a notice of any number of lines", () => {
    const raised = createRaised();
    raised.start("console:a");
    expect(
      raised.add(
        "console:a",
        Array.from({ length: 300_000 }, () => "x"),
      ),
    ).toBe(true);
    expect(raised.model("console:a")).toMatchObject({ dropped: 300_000 - LIVE });
  });
});

describe("the Notifications tab", () => {
  it("is the same result until another is heard", () => {
    const heard = [{ at: 0, channel: "jobs", payload: "1", pid: 7 }];
    const l = { channels: ["jobs"], pending: [], heard, dropped: 0, unseen: 0, stopped: [] };
    const set = notificationsTab(l).set;
    expect(notificationsTab({ ...l, unseen: 0 }).set).toBe(set);
    heard.push({ at: 1, channel: "jobs", payload: "2", pid: 7 });
    expect(notificationsTab(l).set?.rows.map((r) => r[2])).toEqual(["1", "2"]);
  });
});

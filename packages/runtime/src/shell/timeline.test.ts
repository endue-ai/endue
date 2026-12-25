// @vitest-environment jsdom
import { expect, it, vi } from "vitest";
import { leads, timeline } from "./timeline";

const now = new Date(2026, 11, 24, 18, 0).getTime();
const at = (day: number, hour: number) => new Date(2026, 11, day, hour, 5).toISOString();

it("tells what was done and when in the order given, with how it went at the start", () => {
  const list = timeline(
    [
      { text: "The run ended", at: at(24, 9), went: "done", sub: "48 tokens" },
      { text: "The run failed", at: at(23, 9), went: "failed" },
      { text: "The run goes on", at: at(23, 8), went: "working" },
      { text: "Something else", at: at(23, 7) },
    ],
    "en",
    now,
  );
  expect(list.matches("ol.desk-timeline")).toBe(true);
  const rows = [...list.children];
  expect(rows.map((row) => row.className)).toEqual([
    "desk-timeline-row is-done",
    "desk-timeline-row is-failed",
    "desk-timeline-row",
    "desk-timeline-row",
  ]);
  expect(rows.map((row) => row.querySelector("time")?.textContent)).toEqual([
    "09:05",
    "Dec 23, 09:05",
    "Dec 23, 08:05",
    "Dec 23, 07:05",
  ]);
  expect(rows[0]?.querySelector(".desk-timeline-sub")?.textContent).toBe("48 tokens");
  expect(rows[2]?.querySelector(".desk-timeline-mark > .desk-star")).not.toBeNull();
  // The mark says nothing that the words do not: it is not read out.
  for (const row of rows)
    expect(row.querySelector(".desk-timeline-mark")?.getAttribute("aria-hidden")).toBe("true");
});

it("marks a row by who did it, a person round and an agent square, and leads on from its words", () => {
  const open = vi.fn();
  const list = timeline(
    [
      { text: "Ada did it", at: "", who: { name: "Ada Lovelace", agent: false } },
      {
        text: leads("Scout did it", { "data-work": "run" }, open),
        at: "soon",
        who: { name: "Scout", agent: true },
      },
    ],
    "en",
    now,
  );
  const marks = [...list.querySelectorAll(".desk-avatar")];
  expect(marks.map((mark) => [mark.textContent, mark.classList.contains("is-agent")])).toEqual([
    ["A", false],
    ["S", true],
  ]);
  // A time that cannot be read is no <time>.
  expect(list.querySelector("time")).toBeNull();
  expect(list.lastElementChild?.querySelector(".desk-timeline-time")?.textContent).toBe("soon");
  list.querySelector<HTMLButtonElement>('button[data-work="run"]')?.click();
  expect(open).toHaveBeenCalledOnce();
});

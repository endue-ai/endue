// @vitest-environment jsdom
// The history adds up the same tokens whichever way it is drawn, and stays quick with thousands of
// sessions: the table holds only the rows in view, sorts within a frame, and the charts are SVG on
// chart tokens.
import { afterEach, expect, it, vi } from "vitest";
import { COLUMNS, sessions, sorted, tokensOf, type UsageRow } from "../ui/history.js";
import { spanOf } from "../ui/spans.js";
import { crowd, NOW, usageAnswer } from "./fixtures";
import { $, $$, mount, pass } from "./harness";

afterEach(() => vi.useRealTimers());

const sum = (rows: UsageRow[]) => rows.reduce((all, row) => all + tokensOf(row), 0);

it("the totals equal desk.agents.usage for the span, whatever the grouping", async () => {
  const usage = await mount();
  for (const name of ["today", "week", "month"] as const) {
    $(`[data-span="${name}"]`).click();
    await pass();
    const { from, to } = spanOf(name, NOW);
    const expected = sum(usageAnswer({ from, to, groupBy: "day" }).rows);
    if (name !== "today") expect(expected).toBeGreaterThan(0);
    for (const by of ["program", "model", "project"] as const) {
      $(`[data-group="${by}"]`).click();
      await pass();
      // The bars, whichever the grouping.
      const bars = $$("#bars [data-bar]").map((bar) => Number(bar.getAttribute("data-total")));
      expect(
        bars.reduce((all, one) => all + one, 0),
        `${name} by ${by}`,
      ).toBe(expected);
      // The total the page draws from.
      expect(
        usage.started().usage.state.usage?.model.reduce((all, row) => all + tokensOf(row), 0),
      ).toBe(expected);
      // The sessions' table and the grid of days and hours.
      const table = usage.started().table?.rows() ?? [];
      expect(
        table.reduce((all, row) => all + row.total, 0),
        `${name} table`,
      ).toBe(expected);
      const cells = $$("#heat rect").map((cell) => Number(cell.getAttribute("data-tokens")));
      expect(
        cells.reduce((all, one) => all + one, 0),
        `${name} grid`,
      ).toBe(expected);
    }
  }
  // The total as the page says it, for the 30 days: 22,328 tokens.
  expect($("#total .num").textContent).toBe("22.3K tokens");
});

it("20 accounts and 5,000 sessions are windowed, sorted within a frame and drawn as SVG in chart tokens", async () => {
  const { accounts, sessions: rows } = crowd();
  const group = (key: "model" | "project", groupBy: string) => {
    const by = new Map<string, UsageRow>();
    for (const row of rows) {
      const id = `${row.account}/${row[key]}`;
      const was = by.get(id) ?? { ...row, input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };
      for (const kind of ["input", "output", "cacheRead", "cacheWrite"] as const)
        was[kind] += row[kind];
      by.set(id, was);
    }
    return { rows: [...by.values()], complete: true, groupBy };
  };
  await mount({
    accounts,
    limits: [],
    usage: (args) =>
      args.groupBy === "session"
        ? { rows, complete: true }
        : args.groupBy === "hour"
          ? { rows: [], complete: true }
          : group(args.groupBy === "project" ? "project" : "model", String(args.groupBy)),
  });
  // Only the rows in view are in the page.
  const lines = $$("#sessions tbody tr[data-session]");
  expect(lines.length).toBeGreaterThan(5);
  expect(lines.length).toBeLessThan(40);
  expect($("#sessions table").getAttribute("aria-rowcount")).toBe("5001");

  // Sorting 5,000 by each column takes under a frame at the median of 20 runs.
  const table = sessions(rows as UsageRow[]);
  for (const column of Object.keys(COLUMNS) as Array<keyof typeof COLUMNS>) {
    const times = Array.from({ length: 20 }, () => {
      const start = performance.now();
      sorted(table, column);
      return performance.now() - start;
    }).sort((a, b) => a - b);
    expect(times[10], column).toBeLessThan(16);
  }
  // And through the page: by sessions' sub-agent turns, the most first.
  $('[data-column="side"]').click();
  const side = $$("#sessions tbody tr[data-session] td:nth-of-type(6)").map((cell) =>
    Number(cell.textContent),
  );
  expect(side[0]).toBe(3);

  // Every chart is SVG, its marks on chart tokens.
  vi.useRealTimers();
  await mount();
  const marks = $$("[data-mark]");
  expect(marks.length).toBeGreaterThan(10);
  for (const mark of marks) {
    expect(mark.closest("svg") ?? mark.closest(".strip-bar"), mark.outerHTML).not.toBeNull();
    expect(mark.style.getPropertyValue("--mark"), mark.outerHTML).toMatch(
      /^var\(--desk-chart-\d+\)$/,
    );
  }
});

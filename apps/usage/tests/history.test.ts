// @vitest-environment jsdom
// The history adds up the same tokens whichever way it is drawn, and stays quick with thousands of
// sessions: the table holds only the rows in view, sorts within a frame, and the charts are drawn on
// chart tokens (SVG, and the day grid's cells).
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
      const cells = $$("#heat [data-tokens]").map((cell) =>
        Number(cell.getAttribute("data-tokens")),
      );
      expect(
        cells.reduce((all, one) => all + one, 0),
        `${name} grid`,
      ).toBe(expected);
    }
  }
  // The total as the page says it, for the 30 days: 22,328 tokens.
  expect($("#total .desk-stat-label").textContent).toBe("Tokens in the last 30 days");
  expect($("#total .num").textContent).toBe("22.3K");
});

it("a few sessions are all in the table at once, while its box is only as tall as its header", async () => {
  const { accounts, sessions: all } = crowd();
  const rows = all.slice(0, 12);
  await mount({
    accounts,
    limits: [],
    usage: (args) =>
      args.groupBy === "session" ? { rows, complete: true } : { rows: [], complete: true },
  });
  // The box sizes to what it holds: before its rows are drawn, it is as tall as its header.
  const box = $("#sessions");
  Object.defineProperty(box, "clientHeight", { configurable: true, get: () => 40 });
  $('[data-span="month"]').click();
  await pass(100);
  expect($$("#sessions tbody tr[data-session]")).toHaveLength(12);
  expect($$("#sessions tr.gap")).toHaveLength(0);
});

it("20 accounts and 5,000 sessions are windowed, sorted within a frame and drawn in chart tokens", async () => {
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

  // Sorting 5,000 by each column takes under a frame. The fastest of 20 runs says so: whatever else the
  // computer does only ever adds to one.
  const table = sessions(rows as UsageRow[]);
  for (const column of Object.keys(COLUMNS) as Array<keyof typeof COLUMNS>) {
    const times = Array.from({ length: 20 }, () => {
      const start = performance.now();
      sorted(table, column);
      return performance.now() - start;
    });
    expect(Math.min(...times), column).toBeLessThan(16);
  }
  // And through the page: by sessions' sub-agent turns, the most first.
  $('[data-column="side"]').click();
  const side = $$("#sessions tbody tr[data-session] td:nth-of-type(6)").map((cell) =>
    Number(cell.textContent),
  );
  expect(side[0]).toBe(3);

  // Every chart's marks are on chart tokens: in SVG, the strip's bar or the day grid.
  vi.useRealTimers();
  await mount();
  const marks = $$("[data-mark]");
  expect(marks.length).toBeGreaterThan(10);
  for (const mark of marks) {
    expect(mark.closest("svg, .strip-bar, .grid"), mark.outerHTML).not.toBeNull();
    expect(mark.style.getPropertyValue("--mark"), mark.outerHTML).toMatch(
      /^var\(--desk-chart-\d+\)$/,
    );
  }
});

it("the key says each kind's tokens and share, and the day grid names its hours and the hours to come", async () => {
  await mount();
  $('[data-span="week"]').click();
  await pass();
  const { from, to } = spanOf("week", NOW);
  const rows = usageAnswer({ from, to, groupBy: "day" }).rows as UsageRow[];
  const compact = new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 });
  // The key: every kind with its tokens, its tip where they come from, as the total's.
  for (const kind of ["input", "output", "cacheRead", "cacheWrite"] as const) {
    const amount = $(`#legend [data-kind="${kind}"] .num`);
    expect(amount.textContent, kind).toBe(
      compact.format(rows.reduce((all, row) => all + row[kind], 0)),
    );
    expect(amount.getAttribute("data-tip")).toBe($("#total .num").getAttribute("data-tip"));
  }
  const shares = $$("#legend .share").map((share) => Number.parseFloat(share.textContent ?? ""));
  const whole = shares.reduce((all, one) => all + one, 0);
  expect(whole).toBeGreaterThan(99);
  expect(whole).toBeLessThan(101);

  // The grid: seven named days of 24 hours, and an axis at 0, 6, 12 and 18.
  expect($$("#heat .day")).toHaveLength(7);
  expect($$("#heat .cell")).toHaveLength(7 * 24);
  const hour = new Intl.DateTimeFormat("en", { hour: "numeric", hourCycle: "h23" });
  expect($$("#heat .hour").map((one) => one.textContent)).toEqual(
    [0, 6, 12, 18].map((h) => hour.format(new Date(2026, 10, 5, h))),
  );
  // The hours after now are hollow and say nothing; the others say their hour and tokens.
  const later = $$("#heat .later");
  expect(later).toHaveLength(23 - new Date(NOW).getHours());
  for (const cell of later) {
    expect(cell.getAttribute("data-tip")).toBeNull();
    expect(cell.getAttribute("data-tokens")).toBe("0");
  }
  const day = new Intl.DateTimeFormat("en", { month: "short", day: "numeric" });
  const time = new Intl.DateTimeFormat("en", {
    ...{ hour: "2-digit", minute: "2-digit", hourCycle: "h23" },
  });
  // The vectors' first hour: Claude Code's 5,735 tokens, with any others of that local hour.
  const first = new Date("2026-11-03T09:00:00Z");
  first.setMinutes(0, 0, 0);
  const named = `${day.format(first)} ${time.format(first)}: `;
  const cell = $$("#heat .cell[data-mark]").find((one) =>
    one.getAttribute("data-tip")?.startsWith(named),
  );
  const tokens = Number(cell?.getAttribute("data-tokens"));
  expect(tokens).toBeGreaterThanOrEqual(5735);
  expect(cell?.getAttribute("data-tip")).toBe(`${named}${compact.format(tokens)} tokens`);
});

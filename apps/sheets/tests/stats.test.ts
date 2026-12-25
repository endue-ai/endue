// @vitest-environment jsdom
// The status line's count, sum and average over a large range: cells read per change of selection.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import { createSheet } from "../ui/model.js";
import { createView } from "../ui/view.js";
import { packSheet, unpackSheet } from "../ui/wire.js";
import { words } from "./harness";

const html = readFileSync(join(import.meta.dirname, "../ui/index.html"), "utf8");
const ROWS = 20_000;
afterEach(() => vi.useRealTimers());

/** 20 000 rows of two numbers and a word: 60 000 cells, the numbers asked for counted. */
function page() {
  let reads = 0;
  const sheet = createSheet({
    name: "Long",
    rows: ROWS,
    cols: 3,
    cellAt: (r, c) => {
      if (c > 2 || r >= ROWS) return undefined;
      return c === 2 ? { t: "s", v: "word", w: "word" } : { t: "n", v: r, w: String(r) };
    },
  });
  const { number } = sheet;
  sheet.number = (r, c) => {
    reads++;
    return number(r, c);
  };
  const parsed = new DOMParser().parseFromString(html, "text/html");
  for (const script of parsed.querySelectorAll("script")) script.remove();
  document.body.replaceWith(document.importNode(parsed.body, true));
  const view = createView(document, undefined, words());
  view.show({
    buffer: "file:~/long.xlsx",
    path: "~/long.xlsx",
    name: "long.xlsx",
    size: 1,
    book: { kind: "sheets", format: "Excel workbook", detail: "", sheets: [sheet] },
  });
  const grid = document.querySelector('[role="grid"]') as HTMLElement;
  const press = (key: string, mods: KeyboardEventInit = {}) =>
    grid.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, ...mods }));
  const stats = () => document.getElementById("stats")?.textContent;
  return { view, press, stats, reads: () => reads };
}

it("a large range that keeps changing is counted once, after it rests", async () => {
  vi.useFakeTimers();
  const { press, stats, reads } = page();
  press("End", { metaKey: true, shiftKey: true });
  for (let i = 0; i < 9; i++) press("ArrowUp", { shiftKey: true });
  // Ten changes of a range of 60 000 cells: the first 10 000 of each, not 600 000.
  expect(reads()).toBe(10 * 10_000);
  expect(stats()).toBe("");
  await vi.runAllTimersAsync();
  expect(reads()).toBe(9 * 10_000 + (ROWS - 9) * 3);
  const [count, sum] = [39_982, 399_620_090].map((n) => n.toLocaleString());
  expect(stats()).toMatch(new RegExp(`^Count ${count} · Sum ${sum} · Average `, "u"));
});

it("closing the file stops the count", async () => {
  vi.useFakeTimers();
  const { view, press, stats } = page();
  press("End", { metaKey: true, shiftKey: true });
  view.show(null);
  await vi.runAllTimersAsync();
  expect(stats()).toBe("");
});

it("a sheet from the worker gives its numbers without decoding the cells", () => {
  const cells = [
    { t: "n", v: 12.5, w: "12.50" },
    { t: "s", v: "7", w: "7" },
    { t: "b", v: true, w: "TRUE" },
    { t: "n", v: 45292, z: "yyyy-mm-dd" },
    { t: "n" },
  ];
  const source = createSheet({
    name: "S",
    rows: 1,
    cols: cells.length,
    cellAt: (r, c) => (r ? undefined : cells[c]),
  });
  const sheet = unpackSheet(packSheet(source));
  const numbers = [...cells.keys(), 9].map((c) => sheet.number(0, c));
  expect(numbers).toEqual([12.5, undefined, undefined, 45292, undefined, undefined]);
});

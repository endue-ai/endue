import { describe, expect, it } from "vitest";
import { browsers, others, type Pages } from "./unharmed";

const FAILED = "main.e2e-hello";
const page = (state: string, loads: number | null = 1) => ({ state, loads });
const desk = (count: number, palette = page("Live { hidden: true }", 2)): Pages => ({
  browsers: count,
  surfaces: {
    [FAILED]: page("Live { hidden: false }"),
    "main.endue-notes": page("Live { hidden: false }"),
    "main.desk-palette": palette,
  },
  pages: { "window:endue.notes": { state: "Live { hidden: false }" } },
});

describe("the pages beside one that failed", () => {
  it("one that went to sleep out of sight is the one it was, and so is the count", () => {
    const before = desk(4);
    const after = desk(3, page("Asleep { hidden: true }", 2));
    expect(others(after, FAILED)).toEqual(others(before, FAILED));
    expect(browsers(after)).toBe(browsers(before));
  });

  it.each([
    ["loaded again", page("Live { hidden: true }", 3)],
    ["died", page("Dead { hidden: true }", 2)],
    ["sleeps in sight", page("Asleep { hidden: false }", 2)],
  ])("one that %s is not", (_, palette) => {
    expect(others(desk(4, palette), FAILED)).not.toEqual(others(desk(4), FAILED));
  });

  it("a browser left open is one too many", () => {
    expect(browsers(desk(5))).toBe(browsers(desk(4)) + 1);
  });

  it("the failed page is not among them, and a window's own page is", () => {
    const names = others(desk(4), FAILED).map((line) => line.split(" ")[0]);
    expect(names).toEqual(["main.desk-palette", "main.endue-notes", "window:endue.notes"]);
  });

  it("a desk that tells of no windows' pages has the others", () => {
    const { pages: _, ...bare } = desk(3);
    expect(others(bare, FAILED)).toHaveLength(2);
  });
});

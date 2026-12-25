// @vitest-environment jsdom
// Where the names of the lines are put, for every path, in both languages and in windows of every
// size that opens with the map. A name is right for one of these and wrong for another.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { distance, middle } from "../ui/geometry.js";
import { placeTags } from "../ui/tags.js";
import { all, find, render } from "./render.js";
import { busy, desktop, notebook } from "./reports.js";

vi.mock("../ui/tags.js", async (original) => {
  const tags = await original<typeof import("../ui/tags.js")>();
  return { ...tags, placeTags: vi.fn(tags.placeTags) };
});

let page: Awaited<ReturnType<typeof render>> | undefined;
beforeEach(() => {
  // jsdom has no layout. These are the widths of the number and the letters in a browser.
  vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockImplementation(function (
    this: HTMLElement,
  ) {
    const words = this.querySelector(".words")?.textContent ?? "";
    if (!words || this.hasAttribute("data-short")) return words && 21;
    return [...words].reduce((sum, c) => sum + (c > "\u2fff" ? 12 : 6.3), 28);
  } as () => number);
});
afterEach(() => {
  page?.dispose();
  vi.restoreAllMocks();
});

type Box = ReturnType<typeof placeTags>[number];

/** How far a box is from the nearest of the lines. */
function away({ left, top, right, bottom }: Box, lines: number[][][]) {
  const points = lines.flatMap((line) =>
    line.slice(1).flatMap((to, i) => {
      const from = line[i] ?? to;
      const count = Math.max(1, Math.ceil(distance(from, to)));
      return Array.from({ length: count + 1 }, (_, j) => middle(from, to, j / count));
    }),
  );
  const to = ([x = 0, y = 0]: number[]) =>
    Math.hypot(Math.max(left - x, 0, x - right), Math.max(top - y, 0, y - bottom));
  return Math.min(...points.map(to));
}

function translator(language: string) {
  const path = join(import.meta.dirname, `../messages/${language}.json`);
  const catalog: Record<string, string> = JSON.parse(readFileSync(path, "utf8"));
  return (key: string, params: Record<string, unknown> = {}) =>
    (catalog[key] ?? key).replace(/\{(\w+)\}/g, (_, name) => String(params[name]));
}

const windows = [
  { width: 1140, height: 545 },
  { width: 1280, height: 709 },
  { width: 1600, height: 950 },
];
const views = Object.entries({ notebook, desktop, busy }).flatMap(([name, reports]) =>
  ["en", "ko"].flatMap((language) =>
    windows.map((size) => ({ name, reports, language, size, width: size.width })),
  ),
);

it.each(views)(
  "stands every name of the $name by its own line ($language, $width px)",
  async ({ name, reports, language, size }) => {
    page = await render(reports, { t: translator(language) }, size);
    const ids = all("#paths [data-path-id]").map((chip) => chip.dataset.pathId ?? "");
    // All paths are shown at first, so they come last for their names to be placed again.
    for (const id of [...ids.filter(Boolean), ""]) {
      find(`#paths [data-path-id="${id}"]`).click();
      const placed = vi.mocked(placeTags).mock;
      const [tags, { lines }] = placed.lastCall ?? [[], { lines: [] }];
      const boxes: Box[] = placed.results.at(-1)?.value ?? [];
      const shown = all(".tag:not([data-off])");
      expect(shown.length).toBeGreaterThan(0);
      expect(boxes).toHaveLength(shown.length);
      for (const [i, box] of boxes.entries()) {
        const own = tags[i]?.lines ?? [];
        const others = lines.filter((line) => !own.includes(line));
        const what = `${shown[i]?.textContent} with ${id || "all paths"}`;
        expect(tags[i]?.width, `${what}, measured with its words`).toBeGreaterThan(28);
        expect(away(box, own), what).toBeLessThan(26);
        for (const line of lines)
          for (const end of [line[0], line.at(-1)])
            expect(away(box, [[end ?? [], end ?? []]]), `an end under ${what}`).toBeGreaterThan(0);
        expect(shown[i]?.hasAttribute("data-short"), what).toBe(box.short);
        if (box.short) {
          // Only where there is no other room: a path's number alone.
          expect(name, what).toBe("desktop");
          continue;
        }
        expect(away(box, own), `its line under ${what}`).toBeGreaterThan(0);
        expect(away(box, others), `another line under ${what}`).toBeGreaterThan(0);
      }
    }
  },
);

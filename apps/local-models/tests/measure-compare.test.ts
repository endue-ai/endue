// @vitest-environment jsdom
// Compare: the records as a table, as a chart, and as text on the clipboard.
import "./english";
import { afterEach, describe, expect, it, vi } from "vitest";
import { modelsView } from "../ui/view-models.js";
import { GB, type Measuring, mountMeasure, QWEN, sysctl } from "./measure-harness.js";

let mounted: Measuring | undefined;
afterEach(async () => {
  document.body.replaceChildren();
  vi.unstubAllGlobals();
  await mounted?.close();
  mounted = undefined;
});

const ODD = { name: 'Odd, "4B" | it', size: 2.6 * GB };
const KIB = 1024 ** 2; // a GiB in ps' KiB

const cells = (row: Element) =>
  [...row.querySelectorAll("th, td")].map((cell) => cell.textContent?.trim() ?? "");
const rowsOf = (table: Element | null) => [...(table?.querySelectorAll("tr") ?? [])].map(cells);

/** A Markdown table's rows; anything that is no such table throws. */
function markdownRows(text: string) {
  const rows = text
    .trim()
    .split("\n")
    .map((line) => {
      if (!/^\|.*\|$/.test(line)) throw new Error(`no row: ${line}`);
      return line
        .slice(1, -1)
        .split(/(?<!\\)\|/)
        .map((cell) => cell.trim().replaceAll("\\|", "|"));
    });
  const [head = [], rule = [], ...body] = rows;
  expect(rule).toHaveLength(head.length);
  for (const cell of rule) expect(cell).toMatch(/^:?-{3,}:?$/);
  for (const row of body) expect(row).toHaveLength(head.length);
  return [head, ...body];
}

/** A CSV's rows, as RFC 4180 has them. */
function csvRows(text: string) {
  const rows: string[][] = [[]];
  const field = /(?:"((?:[^"]|"")*)"|([^",\r\n]*))(,|\r\n|$)/y;
  while (field.lastIndex < text.length) {
    const found = field.exec(text);
    if (!found) throw new Error("no CSV");
    rows.at(-1)?.push(found[1]?.replaceAll('""', '"') ?? found[2] ?? "");
    if (found[3] === "\r\n" && field.lastIndex < text.length) rows.push([]);
    if (found[3] === "") break;
  }
  return rows;
}

describe("Compare", () => {
  it("the copy is a valid Markdown table and CSV with the screen's rows", async () => {
    const writeText = vi.fn(async (_text: string) => {});
    vi.stubGlobal("navigator", Object.assign(navigator, { clipboard: { writeText } }));
    mounted = await mountMeasure({ files: [QWEN, ODD], llama: { rss: 3 * KIB } });
    const { app, bridge, hooks } = mounted;
    const { el } = modelsView(app as never);
    document.body.append(el);
    const press = (name: string) => {
      const found = [...el.querySelectorAll("button")].find((b) => b.textContent?.trim() === name);
      if (!found) throw new Error(`no button ${name}`);
      found.click();
    };
    press("Measurements");
    expect(el.querySelector(".lm-measurements")?.textContent).toContain("Nothing is measured yet");

    await mounted.run(mounted.config({ ctx: 4096 }));
    hooks.rss = 4.5 * KIB;
    hooks.speeds = () => ({ prompt: 120, generation: 12.3 });
    await mounted.run(mounted.config({ ctx: 16384 }, ODD.name), ODD.name);
    hooks.onChat = () => {
      bridge.machine.outputs["/usr/sbin/sysctl"] = sysctl(4);
    };
    await mounted.run(mounted.config({ ctx: 8192 }));

    const table = el.querySelector(".lm-measurements table:not(.sr-only)");
    const screen = rowsOf(table);
    const [head = [], ...body] = screen;
    expect(head).toEqual([
      "Model",
      "Quantization",
      "Context",
      "Prompt speed",
      "Generation speed",
      "Peak memory",
      "Date",
    ]);
    const date = expect.stringMatching(/2026/);
    expect(body).toEqual([
      [QWEN.name, "Q4_K_M", "8K", "—", "—", "Stopped at 4.5 GB", date],
      [ODD.name, "Q4_K_M", "16K", "120 tokens/s", "12.3 tokens/s", "4.5 GB", date],
      [QWEN.name, "Q4_K_M", "4K", "352 tokens/s", "44.6 tokens/s", "3 GB", date],
    ]);

    press("Copy as Markdown");
    await vi.waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
    expect(markdownRows(writeText.mock.calls[0]?.[0] ?? "")).toEqual(screen);

    press("Copy as CSV");
    await vi.waitFor(() => expect(writeText).toHaveBeenCalledTimes(2));
    const csv = writeText.mock.calls[1]?.[0] ?? "";
    expect(csv).toContain('"Odd, ""4B"" | it"');
    expect(csvRows(csv)).toEqual(screen);

    // The chart: one mark a finished record, in the chart's tokens, and its rows as a table.
    const chart = el.querySelector(".lm-measurements svg[role='img']");
    expect(chart?.getAttribute("aria-label")).toBeTruthy();
    const marks = [...(chart?.querySelectorAll("circle") ?? [])];
    expect(marks).toHaveLength(2);
    for (const mark of marks)
      expect(mark.getAttribute("fill")).toMatch(/^var\(--desk-chart-\d+\)$/);
    expect(chart?.outerHTML).not.toContain("style=");
    const at = marks.map((m) => [Number(m.getAttribute("cx")), Number(m.getAttribute("cy"))]);
    // More memory is further right, more speed is further up.
    expect(at[0]?.[0]).toBeGreaterThan(at[1]?.[0] ?? Number.NaN);
    expect(at[0]?.[1]).toBeGreaterThan(at[1]?.[1] ?? Number.NaN);
    const [chartHead, ...chartRows] = rowsOf(el.querySelector(".lm-measurements table.sr-only"));
    expect(chartHead).toEqual(["Model", "Generation speed", "Peak memory"]);
    expect(chartRows).toEqual(
      body.filter((row) => row[4] !== "—").map((row) => [row[0], row[4], row[5]]),
    );
  }, 20_000);
});

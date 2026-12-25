// @vitest-environment jsdom
// The x a chart is about (ADR 0894): named by an entry's title, its time or a range's value, lit
// until the person points at another; and a chart whose part changes stays the same chart.
import { afterEach, describe, expect, it, vi } from "vitest";
import { CARD, mountErisCard, UPDATE } from "../eris-card/commands";
import type { ShellCtx } from "../shell/context";
import { emptyState, Store } from "../shell/state";
import type { Did } from "./answers";
import { type Chart, readBlocks } from "./blocks";
import { redrawChart } from "./chart";
import { litAt } from "./chart-values";
import { partWords } from "./copy";
import { answerHub } from "./hub";
import { mountErisAnswers } from "./mount";
import { type Hooks, renderBlocks } from "./render";

const chart = (part: Record<string, unknown>): Chart => {
  const [block] = readBlocks([{ type: "chart", ...part }]);
  if (block?.type !== "chart") throw new Error("not a chart");
  return block;
};
const week = [
  { title: "월", value: 3 },
  { title: "화", value: 5 },
  { title: "수", value: 9 },
];

afterEach(() => vi.useRealTimers());

describe("the x a chart is about", () => {
  it("is read as text or a number, and refused when it is neither or too long", () => {
    expect(chart({ entries: week, highlight: " 수 " }).highlight).toBe("수");
    expect(chart({ entries: week, highlight: 3 }).highlight).toBe("3");
    for (const none of [undefined, null, ""])
      expect("highlight" in chart({ entries: week, highlight: none })).toBe(false);
    expect(() => chart({ entries: week, highlight: ["수"] })).toThrow(
      /blocks\[0\]\.highlight must be text/,
    );
    expect(() => chart({ entries: week, highlight: "수".repeat(201) })).toThrow(
      /highlight is longer than 200 characters/,
    );
  });

  it("is a position by its title, the first where two have it, none where no entry has it", () => {
    expect(litAt(chart({ entries: week, highlight: "수" }), "ko")).toBe(2);
    expect(litAt(chart({ entries: week, highlight: "일" }), "ko")).toBeUndefined();
    expect(litAt(chart({ entries: week }), "ko")).toBeUndefined();
    const twice = [...week, { title: "수", value: 1 }];
    expect(litAt(chart({ entries: twice, highlight: "수" }), "ko")).toBe(2);
  });

  it("is a position a few series share, counted once", () => {
    const entries = week.flatMap((e) => [
      { ...e, group: "서울" },
      { ...e, group: "부산" },
    ]);
    expect(litAt(chart({ entries, highlight: "화" }), "ko")).toBe(1);
  });

  it("is a time however it is written, at its place in time order", () => {
    const entries = [
      { start: "2026-12-22T09:00:00Z", value: 2 },
      { start: "2026-12-21T09:00:00Z", value: 1 },
      { start: "2026-12-23T09:00:00Z", value: 3 },
    ];
    const at = (highlight: string) => litAt(chart({ entries, highlight }), "ko");
    expect(at("2026-12-22T09:00:00Z")).toBe(1);
    expect(at("2026-12-22T18:00:00+09:00")).toBe(1);
    expect(at("내일")).toBeUndefined();
  });

  it("is a value of a chart's range, with its unit or without, as the range stands now", () => {
    const block = chart({
      each: { name: "y", from: 1, to: 5, unit: "년" },
      lines: [{ value: "=y * 2" }],
      highlight: 3,
    });
    expect(litAt(block, "ko")).toBe(2);
    expect(litAt({ ...block, highlight: "3년" }, "ko")).toBe(2);
    expect(litAt({ ...block, highlight: "9" }, "ko")).toBeUndefined();
  });
});

describe("a chart in her answer, drawn in place", () => {
  const hooks = (did: Did): Hooks => ({
    words: partWords("ko"),
    locale: "ko-KR",
    did: (part, value) => {
      if (value === null) delete did[part];
      else did[part] = value;
    },
    say: () => {},
  });
  const viewOf = (el: Element | undefined) =>
    el?.querySelector("desk-universal-view") as HTMLElement & {
      point: number | null;
      data: { entries: unknown[] };
    };

  it("lights the x it is about, by its place among the positions", () => {
    const [el] = renderBlocks([chart({ entries: week, highlight: "수" })], {}, hooks({}));
    expect(viewOf(el).getAttribute("highlight")).toBe("2");
    const [none] = renderBlocks([chart({ entries: week, highlight: "일" })], {}, hooks({}));
    expect(viewOf(none).hasAttribute("highlight")).toBe(false);
  });

  it("takes other values, another kind, a new source and what is lit, and keeps its table shown", () => {
    const did: Did = {};
    const [el] = renderBlocks([chart({ entries: week, unit: "mm" })], did, hooks(did));
    if (!el) throw new Error("no chart");
    document.body.replaceChildren(el);
    const view = viewOf(el);
    el.querySelector<HTMLElement>(".desk-figure-switch")?.click();
    const next = chart({
      kind: "line",
      entries: week.slice(1),
      source: "기상청",
      highlight: "수",
    });
    expect(redrawChart(el, next, did)).toBe(true);
    expect(viewOf(el)).toBe(view);
    expect(view.data.entries).toHaveLength(2);
    expect(view.shadowRoot?.querySelector(".chart")?.getAttribute("data-chart")).toBe("line");
    expect([view.getAttribute("unit"), view.getAttribute("highlight")]).toEqual([null, "1"]);
    expect(el.querySelector(".desk-source")?.textContent).toBe("기상청");
    const table = el.querySelector<HTMLElement>(".desk-answer-table");
    expect([table?.hidden, view.hidden]).toEqual([false, true]);
    expect(table?.querySelectorAll("tbody tr")).toHaveLength(2);
    // What is no chart is not drawn over.
    expect(redrawChart(document.createElement("p"), next, did)).toBe(false);
  });

  it("a pick stays with the chart while the answer keeps it, and goes when the answer lets go", () => {
    const did: Did = { "0": { at: 1, words: "화: 5" } };
    const [el] = renderBlocks([chart({ entries: week })], did, hooks(did));
    if (!el) throw new Error("no chart");
    expect(viewOf(el).point).toBe(1);
    redrawChart(el, chart({ entries: [...week, { title: "목", value: 4 }] }), did);
    expect(viewOf(el).point).toBe(1);
    redrawChart(el, chart({ entries: week }), {});
    expect(viewOf(el).point).toBeNull();
  });

  /** The desk with her answers and her card's commands. */
  function desk() {
    document.body.replaceChildren();
    const root = document.createElement("div");
    document.body.append(root);
    const commands = new Map<string, (args: unknown, from: unknown) => unknown>();
    const ctx = {
      store: new Store(emptyState("ko")),
      wall: () => Date.parse("2026-12-22T10:00:00Z"),
      runtime: {
        commands: {
          define: (id: string, spec: { run: (args: unknown) => unknown }) => {
            commands.set(id, spec.run);
            return () => commands.delete(id);
          },
          run: () => Promise.resolve(),
        },
      },
    } as unknown as ShellCtx;
    mountErisAnswers(root, ctx);
    mountErisCard(ctx, { call: () => Promise.resolve({}) });
    const part = () => root.querySelector('[data-part="chart"]') ?? undefined;
    const run = (id: string, args: unknown) => Promise.resolve(commands.get(id)?.(args, {}));
    return { hub: answerHub(ctx), part, run };
  }

  it("grows in place as her words come", () => {
    vi.useFakeTimers();
    const { hub, part } = desk();
    const turn = hub.turn("이번 주 비?");
    const fence = "```";
    const said = (days: number, close = "") => {
      const entries = week.slice(0, days).map((entry) => JSON.stringify(entry));
      const open = `{"type":"chart","highlight":"수","entries":[${entries.join(",")}`;
      return `수요일이 가장 많습니다.\n\n${fence}part\n${open}${close}`;
    };
    turn.answer(said(2));
    vi.advanceTimersByTime(100);
    const first = part();
    const view = viewOf(first);
    expect(view.data.entries).toHaveLength(2);
    // The x it is about has not come yet: none is lit.
    expect(view.hasAttribute("highlight")).toBe(false);
    turn.answer(said(3));
    vi.advanceTimersByTime(100);
    expect(part()).toBe(first);
    expect(view.data.entries).toHaveLength(3);
    expect(view.getAttribute("highlight")).toBe("2");
    turn.end({ text: said(3, `]}\n${fence}`) });
    expect(part()).toBe(first);
  });

  it("is the same chart through a change to its part", async () => {
    const { part, run } = desk();
    await run(CARD, { title: "비", blocks: [{ type: "chart", entries: week, highlight: "수" }] });
    const first = part();
    const entries = week.map((entry) => ({ ...entry, value: entry.value + 1 }));
    await run(UPDATE, { set: [{ index: 0, block: { type: "chart", entries } }] });
    expect(part()).toBe(first);
    expect(viewOf(first).data.entries).toMatchObject([{ value: 4 }, { value: 6 }, { value: 10 }]);
    expect(viewOf(first).hasAttribute("highlight")).toBe(false);
  });
});

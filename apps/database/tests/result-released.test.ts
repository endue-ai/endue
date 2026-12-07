// @vitest-environment jsdom
// A closed result is let go: neither the grid nor a Chart tab still holds its rows, and the workers
// that hold a copy of its columns stop when a console closes.
import { readFileSync } from "node:fs";
import { setFlagsFromString } from "node:v8";
import { runInNewContext } from "node:vm";
import { expect, it, vi } from "vitest";
import { createChartClient } from "../ui/chart/client.js";
import { createChartEngine } from "../ui/chart/engine.js";
import { createCharts } from "../ui/chart/view.js";
import { createRowsClient } from "../ui/grid/rows-client.js";
import { answer } from "../ui/grid/worker.js";
import { createView } from "../ui/view.js";
import { createGrid } from "../ui/view-grid.js";
import { SAVED } from "./harness";

setFlagsFromString("--expose-gc");
const collect = runInNewContext("gc") as () => void;

const turn = () => new Promise((resolve) => setTimeout(resolve));
const result = (count: number) => ({
  columns: ["id", "team"],
  rows: Array.from({ length: count }, (_, i) => [String(i), i % 2 ? "odd" : "even"]),
  truncated: false,
});

it("the grid and a Chart tab hold nothing of a result that closed", async () => {
  document.body.innerHTML = '<div id="results"><div id="result"></div></div><i id="totals"></i>';
  const host = document.getElementById("result") as HTMLElement;
  const grid = createGrid(document, host, () => undefined);
  const charts = createCharts(document, () => undefined);
  const context = { edit: null, server: false, key: "result:c:1:0" };
  const show = () => {
    const set = result(50);
    grid.render({ label: "Result", kind: "rows", statement: 0, set }, true, context);
    // A block of two cells, whose totals are counted.
    const press = (key: string, shiftKey = false) =>
      host
        .querySelector("[role=grid]")
        ?.dispatchEvent(new KeyboardEvent("keydown", { key, shiftKey, bubbles: true }));
    press("ArrowDown", true);
    expect(document.getElementById("totals")?.textContent).toContain("Count 2");
    grid.render(null, true, context);
    charts.show(host, { label: "Chart", kind: "chart", statement: 0, chart: { set } } as never);
    charts.hide();
    grid.render(null, true, context);
    // jsdom's selectors remember the last elements they searched.
    document.body.querySelectorAll("p > .none");
    return new WeakRef(set);
  };
  const kept = show();
  await turn();
  collect();
  await turn();
  collect();
  expect(kept.deref() === undefined).toBe(true);
});

/** A worker that answers a turn later, and the ones started and stopped so far. */
function workers(reply: () => (message: never) => unknown) {
  const posted: Array<{ data: object }> = [];
  const stopped = vi.fn();
  const start = vi.fn(() => {
    const answers = reply();
    const worker = {
      onmessage: null as ((event: { data: unknown }) => void) | null,
      postMessage(message: { data: object }) {
        posted.push(message);
        setTimeout(() => worker.onmessage?.({ data: answers(message as never) }));
      },
      terminate: stopped,
    };
    return worker as unknown as Worker;
  });
  return { start, stopped, sent: () => posted.map((p) => Object.keys(p.data)) };
}

const byTeam = { numeric: [true, false], sort: [{ column: 1, dir: "desc" }], filters: [] };
it.each([
  [
    "grid",
    () => answer,
    (start: never) => {
      const client = createRowsClient(start, 10);
      const input = { ...byTeam, text: "", search: [0, 1] } as never;
      return { client, ask: () => client.order(result(20), null, input) };
    },
  ],
  [
    "chart",
    () => createChartEngine().answer,
    (start: never) => {
      const client = createChartClient(start, 10);
      const rows = Array.from({ length: 20 }, (_, i) => i);
      return { client, ask: () => client.totals(result(20), null, rows, [1]) };
    },
  ],
])(
  "the %s's worker stops when a console closes, unless it is answering",
  async (_, reply, over) => {
    const { start, stopped, sent } = workers(reply as never);
    const { client, ask } = over(start as never);
    client.release();
    const asked = ask();
    client.release();
    expect(stopped).not.toHaveBeenCalled();
    const first = await asked;
    client.release();
    expect(stopped).toHaveBeenCalledTimes(1);
    // The next question starts another, which is sent the column again.
    expect(await ask()).toEqual(first);
    expect(start).toHaveBeenCalledTimes(2);
    expect(sent()).toEqual([["1"], ["1"]]);
  },
);

it("closing a console stops the grid's and the chart's workers", async () => {
  const html = readFileSync("apps/database/ui/index.html", "utf8");
  document.body.innerHTML = new DOMParser().parseFromString(html, "text/html").body.innerHTML;
  const { start, stopped } = workers(() => (message: { kind: string }) => {
    const { answer: chart } = createChartEngine();
    return message.kind === "order" ? answer(message as never) : chart(message as never);
  });
  const view = createView(document, () => undefined, [], { startWorker: start });
  const set = result(15_000);
  const tabs = [
    { label: "Result", kind: "rows", statement: 0, set },
    { label: "Chart", kind: "chart", statement: 0, chart: { set } },
  ];
  const show = (tab: number) =>
    view.console(
      {
        id: "b-1",
        kind: "console",
        connection: "c-prod",
        name: "db: Shop",
        text: "",
        table: null,
        execution: { at: 1 },
        shown: { tabs, open: 0, summary: "Done" },
        running: false,
        tab,
      } as never,
      SAVED[1] ?? null,
    );
  show(0);
  document
    .querySelector("#result [role=grid]")
    ?.dispatchEvent(new KeyboardEvent("keydown", { key: "s", bubbles: true }));
  show(1);
  await turn();
  expect(start).toHaveBeenCalledTimes(2);
  view.closed?.("b-1");
  expect(stopped).toHaveBeenCalledTimes(2);
});

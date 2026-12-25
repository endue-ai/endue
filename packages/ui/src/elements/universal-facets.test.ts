import type { UniversalData } from "@endue-ai/bridge";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
// Before the elements: it installs the DOM they extend.
import "./test-dom";
import {
  type DeskUniversalActionDetail,
  type DeskUniversalViewSpec,
  defineElements,
} from "./index";
import { queryAll, reset } from "./test-dom";
import type { DeskUniversalFacetsDetail, FacetValues } from "./universal-facets";

defineElements();

const runs: UniversalData = {
  entries: [
    { id: "r1", title: "Fix the login", status: "running", session: "s1" },
    { id: "r2", title: "Write the docs", status: "done" },
  ],
};

const view: DeskUniversalViewSpec = {
  id: "example.runs",
  type: "list",
  types: ["list", "detail"],
  facets: [
    {
      id: "tokens",
      title: "Tokens",
      command: "example.usage.rows",
      args: { session: "{session}" },
      aggregate: "sum",
      actions: [{ command: "example.usage.open", title: "Open", args: { session: "{session}" } }],
    },
    {
      id: "limit",
      title: "Limit",
      command: "example.usage.left",
      aggregate: "max",
      full: 100,
      text: "{value}% used",
    },
    {
      id: "ports",
      title: "Ports",
      command: "example.ports.list",
      text: "{count} processes on {values}",
      actions: [
        { command: "example.ports.open", title: "Open", args: { run: "{id}" } },
        { command: "example.ports.stop", title: "Stop", args: { pid: "{item.pid}" } },
      ],
    },
    { id: "places", title: "Places", command: "example.traffic.list" },
  ],
};

const found: FacetValues = {
  values: new Map([
    [
      "r1",
      [
        { id: "tokens", count: 1, value: 12_500, values: [], items: [] },
        { id: "limit", count: 2, value: 72, values: [], items: [] },
        {
          id: "ports",
          count: 2,
          value: 2,
          values: ["3000", "5173"],
          items: [
            { title: "node", detail: "3000", item: { pid: 10 } },
            { title: "vite", detail: "5173", item: { pid: 11 } },
          ],
        },
      ],
    ],
    ["r2", [{ id: "tokens", count: 0, value: null, values: [], items: [] }]],
  ]),
  off: ["places"],
};

function mount(type: "list" | "detail" = "list") {
  const element = document.createElement("desk-universal-view");
  element.setAttribute("locale", "en-US");
  element.setAttribute("type", type);
  element.view = view;
  element.data = runs;
  const announced: DeskUniversalFacetsDetail[] = [];
  element.addEventListener("desk-facets", (event) => {
    announced.push((event as CustomEvent<DeskUniversalFacetsDetail>).detail);
  });
  document.body.append(element);
  const root = element.shadowRoot as unknown as Element;
  const all = (cls: string, under: Node = root) =>
    queryAll(under, (el) => el.getAttribute("class") === cls);
  const card = (id: string) =>
    all("entry").find((el) => el.getAttribute("data-key") === id) as HTMLElement;
  return { element, root, all, card, announced };
}

beforeEach(() => {
  reset();
  vi.useFakeTimers();
});
afterEach(() => vi.useRealTimers());

describe("desk-universal-view facets", () => {
  it("draws the count form on a card and the list form in the detail", async () => {
    const { element, all, card, announced } = mount();
    // The entries drawn are said once a frame, so the page asks their sources.
    await vi.advanceTimersByTimeAsync(20);
    expect(announced.at(-1)?.entries.map((e) => e.key)).toEqual(["r1", "r2"]);

    element.facets = found;
    const chips = all("entry-facet", card("r1"));
    expect(chips.map((el) => el.getAttribute("data-facet"))).toEqual(["tokens", "limit", "ports"]);
    expect(all("entry-facet-text", card("r1")).map((el) => el.textContent)).toEqual([
      "Tokens 12.5K",
      "72% used",
      "2 processes on 3000 and 5173",
    ]);
    // A thin bar where the facet says what fills it; no box, zero or error without a value.
    expect(all("entry-facet-bar", card("r1"))).toHaveLength(1);
    expect(all("entry-facet-fill", card("r1"))[0]?.style.transform).toBe("scaleX(0.7200)");
    expect(all("entry-facet", card("r2"))).toEqual([]);
    expect(all("entry-facets", card("r2"))[0]?.hidden).toBe(true);
    expect(all("facet-off")).toEqual([]);

    // A chip opens its facet with the entry's fields.
    const heard: DeskUniversalActionDetail[] = [];
    element.addEventListener("desk-action", (event) => {
      heard.push((event as CustomEvent<DeskUniversalActionDetail>).detail);
    });
    (chips[0] as HTMLElement).click();
    expect(heard.map((d) => [d.action.command, d.entry.id])).toEqual([
      ["example.usage.open", "r1"],
    ]);

    // The detail: each kept item as a row with the facet's actions, the off sources named once.
    element.setAttribute("type", "detail");
    element.facets = found;
    expect(all("facet-row-title").map((el) => el.textContent)).toEqual(["node", "vite"]);
    expect(all("facet-action").map((el) => el.textContent)).toEqual([
      "Open",
      "Stop",
      "Open",
      "Stop",
    ]);
    (all("facet-action")[3] as HTMLElement).click();
    expect(heard.at(-1)?.action.command).toBe("example.ports.stop");
    expect(heard.at(-1)?.item).toEqual({ pid: 11 });
    expect(all("facet-off").map((el) => el.textContent)).toEqual([
      "Not shown while off: example.traffic",
    ]);

    // The app names its sources.
    element.messages = (id) => (id === "source.example.traffic" ? "Traffic" : undefined);
    element.facets = found;
    expect(all("facet-off").map((el) => el.textContent)).toEqual(["Not shown while off: Traffic"]);
  });

  it("says no entry is in view while the view is hidden", async () => {
    const { element, announced } = mount();
    await vi.advanceTimersByTimeAsync(20);
    element.hidden = true;
    await vi.advanceTimersByTimeAsync(20);
    expect(announced.at(-1)?.entries).toEqual([]);
    element.hidden = false;
    await vi.advanceTimersByTimeAsync(20);
    expect(announced.at(-1)?.entries).toHaveLength(2);
  });
});

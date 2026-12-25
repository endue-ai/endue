// @vitest-environment jsdom
// What the explorer costs to draw: a pass of the schema cache redraws its progress without reading
// the open folders again, the folders read when it ends are one draw that never goes back to
// "Loading…", a redraw makes the elements of the rows that changed, and the filter waits for a
// pause in the typing.
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Node } from "../ui/explorer.js";
import { createView } from "../ui/view.js";
import { createTree } from "../ui/view-tree.js";
import { type Mounted, mount, SAVED } from "./harness";
import { catalogScript, shop } from "./pg-catalog";

const row = (label: string, more: Partial<Node> = {}): Node => ({
  key: `c-1/${label}`,
  kind: "table",
  label,
  detail: "",
  level: 2,
  expandable: true,
  expanded: false,
  connection: "c-1",
  ...more,
});
const connection = (detail: string) => row("Shop", { kind: "connection", level: 1, detail });
const tables = (count: number) => Array.from({ length: count }, (_, i) => row(`t${i}`));

describe("a pass of the schema cache", () => {
  const at = (m: Mounted, label: string) => m.view.trees.at(-1)?.find((r) => r.label === label);
  const until = async (m: Mounted, test: () => unknown) => {
    for (let i = 0; i < 60 && !test(); i++) await m.settle();
    expect(test()).toBeTruthy();
  };

  it("draws its progress without reading the open folders again", async () => {
    const model = shop();
    const m = await mount({
      store: { connections: SAVED },
      script: catalogScript(
        () => model,
        (sql) => {
          if (/^alter table/iu.test(sql)) (model.public as { mark: string }).mark = "10.4:400";
          return {};
        },
      ),
      pick: () => "yes",
    });
    for (const label of ["Shop", "public", "Tables", "people", "Columns", "Keys"]) {
      await until(m, () => at(m, label));
      m.app.toggle(at(m, label) as Node, true);
    }
    await until(m, () => at(m, "joined"));
    await m.host.command("endue.database.console", { connection: "Shop" });
    m.view.text = "alter table public.people add column age integer";
    const runs = m.sessions().flat().length;
    m.view.trees.length = 0;
    await m.host.command("endue.database.run");
    // The console's statement, the fingerprints and the nine readers of the one schema.
    await until(m, () => m.sessions().flat().length === runs + 11 && at(m, "joined"));
    await m.settle();
    // One a step and one at the end (77 before, 55 of them without the columns).
    expect(m.view.trees.length).toBeLessThanOrEqual(13);
    for (const rows of m.view.trees) expect(rows.map((r) => r.label)).toContain("joined");
  });
});

describe("a redraw of the tree", () => {
  const drawnOn = (tree: HTMLElement) => [...tree.children] as HTMLElement[];
  const labels = (tree: HTMLElement) =>
    drawnOn(tree).map((node) => node.querySelector(".label")?.textContent);

  it("makes the elements of the rows that changed, and keeps the cursor and the focus", () => {
    document.body.innerHTML = '<div id="tree" role="tree"></div>';
    const tree = document.getElementById("tree") as HTMLElement;
    const { render, nodeAt } = createTree(document, tree, () => undefined);
    const many = tables(1000);
    render([connection("reading"), ...many]);
    const before = drawnOn(tree);
    before[500]?.click();
    const made = vi.spyOn(document, "createElement");

    // A pass's progress: the connection's row alone.
    render([connection("read 14:05"), ...many]);
    expect(made.mock.calls.length).toBeLessThan(10);
    expect(drawnOn(tree).slice(1)).toEqual(before.slice(1));
    expect(tree.querySelector(".desk-tree-meta")?.textContent).toBe("read 14:05");
    expect(document.activeElement).toBe(before[500]);

    // A folder opens above the cursor: its rows alone, and the cursor stays on its own.
    made.mockClear();
    const inside = [row("id", { kind: "column" }), row("name", { kind: "column" })];
    const [t0, ...rest] = many;
    render([connection("read 14:05"), { ...(t0 as Node), expanded: true }, ...inside, ...rest]);
    expect(made.mock.calls.length).toBeLessThan(20);
    expect(labels(tree).slice(0, 5)).toEqual(["Shop", "t0", "id", "name", "t1"]);
    expect(drawnOn(tree)).toHaveLength(1003);
    expect(document.activeElement).toBe(before[500]);
    const selected = tree.querySelectorAll('[aria-selected="true"], [tabindex="0"]');
    expect([...selected]).toEqual([before[500]]);
    expect(nodeAt(before[500])?.label).toBe("t499");
    expect(nodeAt(tree.children[3])?.label).toBe("name");
    made.mockRestore();

    // Nothing left, and back.
    render([]);
    expect(tree.textContent).not.toContain("t1");
    expect(tree.querySelector(".empty")).not.toBeNull();
    render([connection("")]);
    expect(labels(tree)).toEqual(["Shop"]);
  });
});

describe("the explorer's filter", () => {
  beforeEach(() => {
    // jsdom lays nothing out; the console's editor asks a range for its boxes.
    Range.prototype.getClientRects = (() => []) as never;
    Range.prototype.getBoundingClientRect = () => new DOMRect();
    const html = readFileSync("apps/database/ui/index.html", "utf8");
    document.body.innerHTML = new DOMParser().parseFromString(html, "text/html").body.innerHTML;
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("waits for a pause in the typing; Enter and Escape do not", () => {
    const filtered: unknown[] = [];
    createView(document, (action, ...args) => {
      if (action === "filter") filtered.push(args[0]);
    });
    const filter = document.getElementById("filter") as HTMLInputElement;
    const type = (text: string) => {
      filter.value = text;
      filter.dispatchEvent(new Event("input"));
    };
    const press = (key: string) => filter.dispatchEvent(new KeyboardEvent("keydown", { key }));
    for (const text of ["p", "pe", "peo", "peop"]) type(text);
    expect(filtered).toEqual([]);
    vi.advanceTimersByTime(500);
    expect(filtered).toEqual(["peop"]);
    type("people");
    press("Enter");
    press("Enter");
    expect(filtered).toEqual(["peop", "people"]);
    press("Escape");
    vi.advanceTimersByTime(500);
    expect(filtered).toEqual(["peop", "people", ""]);
  });
});

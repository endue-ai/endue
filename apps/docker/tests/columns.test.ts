// The lists' columns fit what they hold (AW-07): the containers' status in words, a dash in an
// empty cell, "Net", and one grid for the whole list so a column is as wide as its widest value;
// Compose projects in three headed columns whose name is never cut and whose files are short.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { parseStats } from "../ui/parse-engine.js";
import { parseContainers, parseProjects } from "../ui/parse-list.js";
import { renderCompose, renderContainers } from "../ui/view-lists.js";
import { type FakeNode, fakeDocument, texts } from "./fake-dom";
import { PROJECTS, PS, STATS } from "./fixtures";
import { useEnglish } from "./words";

useEnglish();

const doc = fakeDocument();
const prefs = { query: "", sort: { key: "name", desc: false } };
const css = readFileSync(join(import.meta.dirname, "../ui/list.css"), "utf8");
/** The declarations of each rule whose selector list holds `selector`, in the sheet's order. */
const rules = (selector: string) =>
  [...css.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/([^{}]+)\{([^{}]*)\}/g)]
    .filter(([, list = ""]) => list.split(",").some((s) => s.trim() === selector))
    .map(
      ([, , body = ""]): Record<string, string> =>
        Object.fromEntries(
          [...body.matchAll(/([\w-]+)\s*:\s*([^;]+);/g)].map(([, name = "", value = ""]) => [
            name,
            value.replace(/\s+/g, " ").trim(),
          ]),
        ),
    );
const cells = (row: { el: unknown } | undefined) =>
  (row?.el as FakeNode | undefined)?.children.map((c) => c.textContent.replace(/\s+/g, " ").trim());

describe("the lists' columns", () => {
  it("status words drop the exit code and empty cells show a dash", () => {
    const model = { containers: parseContainers(PS), stats: parseStats(STATS), all: true };
    const { rows, nodes } = renderContainers(doc, model, prefs, new Set());
    const head = (nodes[0] as unknown as FakeNode).children.map((c) => c.textContent.trim());
    expect(head).toEqual(["", "Name ↑", "Image", "Ports", "CPU", "Memory", "Net", "Status"]);
    // A stopped container: no ports, no resource use, its status without the exit code.
    expect(cells(rows.at(-1))).toEqual([
      "",
      "scratch",
      "alpine:3.20",
      "–",
      "–",
      "–",
      "–",
      "Exited 2 days ago",
    ]);
    // Its resource cells keep their kind, so a narrow list hides its Net as it does a running one's.
    const kinds = (rows.at(-1)?.el as unknown as FakeNode | undefined)?.all("span.metric");
    expect(kinds?.map((c) => c.className)).toEqual([
      "metric cpu none",
      "metric mem none",
      "metric net none",
    ]);
    const status = (rows.at(-1)?.el as unknown as FakeNode | undefined)?.children.at(-1);
    expect(status?.attributes.title).toBe("Exited (137) 2 days ago");
    // A running one: its resource use waits for the stats stream behind a dash.
    expect(cells(rows[1])).toEqual([
      "",
      "db",
      "postgres:17",
      "127.0.0.1:5432→5432",
      "–",
      "–",
      "–",
      "Up 6 hours (healthy)",
    ]);
  });

  it("compose rows have columns and short paths", () => {
    const model = {
      projects: parseProjects(PROJECTS),
      containers: parseContainers(PS).filter((c) => c.project),
    };
    const { rows, nodes } = renderCompose(doc, model, prefs, new Set(["compose:shop"]));
    const head = nodes[0] as unknown as FakeNode;
    expect(head.className).toBe("row head compose");
    expect(head.children.map((c) => c.textContent.trim())).toEqual([
      "",
      "",
      "Name ↑",
      "Status",
      "Files",
    ]);
    expect(texts(rows)).toEqual([
      "▾ old-demo 4 exited, 1 running ~/demo/compose.yaml",
      "▸ shop 2 running ~/shop/compose.yaml +1 file",
    ]);
    const files = (rows[1]?.el as unknown as FakeNode | undefined)?.children.at(-1);
    expect(files?.attributes.title).toBe(
      "/Users/me/shop/compose.yaml\n/Users/me/shop/compose.override.yaml",
    );
    // An open project's services keep its columns: the dot under its dot, the service under its
    // name, the status under Status, and the image, ports and resource use in the last column.
    const open = renderCompose(doc, model, prefs, new Set());
    const db = open.rows.find((r) => (r.item as { name?: string }).name === "shop-db-1");
    const parts = (db?.el as unknown as FakeNode | undefined)?.children;
    expect(parts?.map((c) => c.className)).toEqual([
      "",
      "dot state-running health-healthy",
      "name",
      "status",
      "use",
    ]);
    expect(parts?.[3]?.textContent).toBe("Up 6 hours (healthy)");
    expect(parts?.[4]?.children.map((c) => c.className)).toEqual([
      "image muted",
      "ports",
      "metric cpu",
      "metric mem",
      "metric net",
    ]);
  });

  it("columns fit their values", () => {
    // The containers list is one grid and each row a subgrid of it: Name as wide as the longest
    // up to half the list, Image, Ports and Status as wide as their values, the numbers fixed.
    const list = ".list:has(> .row.head.containers)";
    const [wide, narrow, phone] = rules(list);
    expect(wide?.["grid-template-columns"]).toBe(
      "max-content fit-content(50%) minmax(8ch, max-content) minmax(5ch, max-content) 11ch 13ch 12ch minmax(9ch, max-content) 1fr",
    );
    // Narrower than 760px, Image and Net go; narrower than 480px, Ports and Memory too.
    expect(narrow?.["grid-template-columns"]).toBe(
      "max-content fit-content(50%) minmax(5ch, max-content) 11ch 13ch minmax(9ch, max-content) 1fr",
    );
    expect(phone?.["grid-template-columns"]).toBe(
      "max-content fit-content(50%) 11ch minmax(9ch, max-content) 1fr",
    );
    // However narrow the list, a name keeps ten characters.
    expect(rules(`${list} > .row.container > .name`)[0]?.["min-width"]).toBe("10ch");
    expect(wide?.["column-gap"]).toBe("var(--desk-space-3)");
    expect(rules(`${list} > *`)[0]?.["grid-column"]).toBe("1 / -1");
    for (const row of [".row.head", ".row.container"])
      expect(rules(`${list} > ${row}`)[0]?.["grid-template-columns"], row).toBe("subgrid");
    // Compose: three headed columns after the caret and the dot, the name never cut.
    const compose = ".list:has(> .row.head.compose)";
    expect(rules(compose)[0]?.["grid-template-columns"]).toBe(
      "max-content 8px max-content max-content minmax(0, 1fr)",
    );
    for (const row of [".row.head", ".row.project", ".row.container"])
      expect(rules(`${compose} > ${row}`)[0]?.["grid-template-columns"], row).toBe("subgrid");
    expect(rules(".row.project > .name")[0]?.overflow).toBe("visible");
    // The column header rows are `.row.head`: no page rule may style a bare `.head` (the grid would
    // move a header given an order, or align its cells to the end).
    const page = readFileSync(join(import.meta.dirname, "../ui/style.css"), "utf8");
    expect(page.replace(/\/\*[\s\S]*?\*\//g, "")).not.toMatch(/(^|[\s,}])\.head\b/);
  });
});

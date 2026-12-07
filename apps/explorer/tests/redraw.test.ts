// What the tree costs: how often it is drawn and sorted, and how often its place is saved.
import { afterEach, describe, expect, it, vi } from "vitest";
import type { DirEntry } from "../../../packages/bridge/src/index";
import { searchBelow } from "../ui/find.js";
import { rows } from "../ui/tree.js";
import { DOCS, dir, disk, file, type Mounted, mount, sample, type Tree } from "./harness";

const WORK = `${DOCS}/Work`;
const changed = (watchId: string, path = DOCS) =>
  ({ event: "fs.changed", data: { watchId, path, change: "created" } }) as const;
const rest = () => new Promise((resolve) => setTimeout(resolve, 100));

afterEach(() => vi.useRealTimers());

describe("drawing the tree", () => {
  it("draws twice at start, however many folders are open", async () => {
    const tree: Tree = { [DOCS]: Array.from({ length: 19 }, (_, i) => dir(`d${i}`)) };
    for (let i = 0; i < 19; i++) tree[`${DOCS}/d${i}`] = [file("a.md"), file("b.md")];
    const { host, view, params } = await mount({
      handlers: disk(tree),
      store: { tree: { expanded: Object.keys(tree), selected: null } },
    });
    expect(params("fs.list")).toHaveLength(20);
    expect(view.shown()).toHaveLength(58);
    expect(view.trees).toHaveLength(2);
    tree[`${DOCS}/d0`]?.push(file("c.md"));
    await host.command("endue.explorer.refresh");
    expect(view.shown()).toHaveLength(59);
    expect(view.trees).toHaveLength(3);
  });

  it("leaves the tree alone when a change lists the same, and draws one that does not", async () => {
    const tree = sample();
    const { host, view, params } = await mount({ handlers: disk(tree) });
    const trees = view.trees.length;
    host.emit(changed("w1"));
    await rest();
    expect(params("fs.list")).toHaveLength(2);
    expect(view.trees).toHaveLength(trees);
    tree[DOCS]?.push(file("new.md"));
    host.emit(changed("w1"));
    await rest();
    expect(view.trees).toHaveLength(trees + 1);
    expect(view.shown()).toContain("1:file:new.md");
  });

  it("lists a folder that changed while closed again when it opens", async () => {
    const tree = sample();
    const { app, host, view, settle } = await mount({ handlers: disk(tree) });
    await app.activate(WORK);
    await settle();
    await app.activate(WORK);
    tree[WORK]?.push(file("new.md"));
    host.emit(changed("w2", WORK));
    await app.activate(WORK);
    expect(view.shown()).toContain("2:file:new.md");
  });

  it("sorts a listing once, for the dotfiles shown and for them hidden", () => {
    const entries = [file("b"), file("a"), file(".c")];
    const filter = vi.fn(Array.prototype.filter);
    Object.defineProperty(entries, "filter", { value: filter });
    const draw = (showHidden: boolean) =>
      rows([DOCS], new Map([[DOCS, { entries }]]), new Set([DOCS]), { showHidden, page: 10 }).map(
        (row) => row.name,
      );
    expect(draw(false)).toEqual(["Documents", "a", "b"]);
    expect(draw(true)).toEqual(["Documents", ".c", "a", "b"]);
    for (let i = 0; i < 5; i++) draw(i % 2 === 0);
    expect(filter).toHaveBeenCalledTimes(2);
  });

  it("a search sorts what it found, not every file it passed", async () => {
    let reads = 0;
    const counted = (name: string): DirEntry => ({
      kind: "file",
      get name() {
        reads++;
        return name;
      },
    });
    const entries = Array.from({ length: 200 }, (_, i) => counted(`f${(i * 7) % 200}`));
    const found = await searchBelow(async () => entries, DOCS, "f199", { showHidden: false });
    expect(found.results.map((r) => r.name)).toEqual(["f199"]);
    // One read for each name it passes, and a few for the one it found.
    expect(reads).toBeLessThan(220);
  });
});

describe("saving the place", () => {
  const saves = (params: Mounted["params"]) =>
    params("store.set").filter((p) => (p as { key: string }).key === "tree");

  it("saves once for a run of arrow keys, with the last row", async () => {
    const store: Record<string, unknown> = {};
    const tree: Tree = { [DOCS]: Array.from({ length: 30 }, (_, i) => file(`f${i}`)) };
    const { app, params } = await mount({ handlers: disk(tree), store });
    vi.useFakeTimers();
    for (let i = 0; i < 20; i++) await app.key("ArrowDown");
    expect(saves(params)).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(1000);
    expect(saves(params)).toHaveLength(1);
    expect(store.tree).toEqual({ expanded: [DOCS], selected: `${DOCS}/f18` });
    await app.key("ArrowDown");
    await app.key("ArrowUp");
    await vi.advanceTimersByTimeAsync(1000);
    expect(saves(params)).toHaveLength(1);
  });

  it("saves what waits when the page goes", async () => {
    const store: Record<string, unknown> = {};
    const { app, settle } = await mount({ handlers: disk(sample()), store });
    await app.key("ArrowDown");
    app.dispose();
    await settle();
    expect(store.tree).toEqual({ expanded: [DOCS], selected: DOCS });
  });
});

// The tree of a large archive: what moving through it and filtering it make again.
import { afterEach, describe, expect, it, vi } from "vitest";
import { buildTree, type Sort, visibleRows } from "../ui/tree.js";
import { zipOf } from "./fixtures";
import { file, mount, READ } from "./harness";

const PATH = "~/Downloads/rows.zip";
const NAMES = ["docs/a.txt", "docs/deep/b.txt", "c.txt", "d.txt"];

afterEach(() => vi.useRealTimers());

async function opened() {
  const mounted = await mount({
    files: { [PATH]: zipOf(NAMES.map((name) => ({ name, data: name }))) },
    grants: [READ("~/Downloads")],
  });
  await mounted.host.command("desk.files.visit", file(PATH));
  await mounted.settle();
  return mounted;
}

describe("the rows of an archive", () => {
  it("are made again when what they show changes, not when one is selected", async () => {
    const { app, view } = await opened();
    const rows = () => view.archives.at(-1)?.rows;
    const first = rows();
    await Promise.all(["c.txt", "d.txt", "docs"].map((name) => app.select(name)));
    expect(view.archives.at(-1)?.selected).toBe("docs");
    expect(rows()).toBe(first);
    app.toggle("docs");
    const open = rows();
    expect(open?.map((r) => r.id)).toEqual(["docs", "docs/deep", "docs/a.txt", "c.txt", "d.txt"]);
    app.mark("c.txt");
    expect(rows()?.find((r) => r.id === "c.txt")?.marked).toBe(true);
    app.sort("name");
    expect(rows()?.at(-1)?.id).toBe("c.txt");
    app.toggle("docs");
    expect(rows()?.map((r) => r.id)).toEqual(["docs", "d.txt", "c.txt"]);
  });

  it("are filtered once the typing stops", async () => {
    const { app, view } = await opened();
    vi.useFakeTimers();
    view.archives.length = 0;
    for (const text of ["b", "b.", "b.t", "b.tx", "b.txt"]) app.filter(text);
    await vi.advanceTimersByTimeAsync(200);
    expect(view.archives).toHaveLength(1);
    expect(view.archives[0]?.filter).toBe("b.txt");
    expect(view.archives[0]?.summary).toMatch(/^1 of 4 files match/);
  });

  it("are found by a Korean word as it is typed, though a Mac wrote the name in its parts", () => {
    const sort: Sort = { by: "name", descending: false };
    const name = "보고서.pdf".normalize("NFD");
    const { root } = buildTree([
      { path: name, kind: "file", size: 1 },
      { path: "other.txt", kind: "file", size: 1 },
    ]);
    const state = { expanded: new Set<string>(), marked: new Set<string>(), sort };
    const shown = visibleRows(root, { ...state, filter: "보고서" });
    expect(shown.rows.map((row) => row.name)).toEqual([name]);
  });

  it("are counted with the folders under folders, and no total when a size is not known", () => {
    const sort: Sort = { by: "name", descending: false };
    const state = { expanded: new Set<string>(), marked: new Set<string>(), sort, filter: "" };
    const entry = (path: string, kind: "file" | "folder", size: number) => ({ path, kind, size });
    const entries = [entry("a", "folder", 0), entry("a/b", "folder", 0), entry("a/b/c", "file", 5)];
    expect(visibleRows(buildTree(entries).root, state).summary).toBe("1 file, 2 folders, 5 bytes");
    entries.push(entry("a/b/d", "file", -1));
    expect(visibleRows(buildTree(entries).root, state).summary).toBe(
      "2 files, 2 folders, size unknown",
    );
  });
});

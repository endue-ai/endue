import { describe, expect, it } from "vitest";
import { Buffers, baseName } from "./buffers";
import { opener } from "./policies/files";

const buffer = (id: string, app: string, extra: { path?: string; modified?: boolean } = {}) => ({
  id,
  name: id,
  app,
  modified: false,
  surface: false,
  ...extra,
});

describe("Buffers", () => {
  it("keeps the order buffers were used in, most recent first", () => {
    const list = new Buffers();
    list.add(buffer("a", "p"));
    list.add(buffer("b", "p"));
    list.touch("b");
    list.touch("a");
    expect(list.list().map((b) => b.id)).toEqual(["a", "b"]);
    expect(list.current()?.id).toBe("a");
    list.remove("a");
    expect(list.current()?.id).toBe("b");
  });

  it("finds buffers by path and app, and updates them", () => {
    const list = new Buffers();
    list.add(buffer("file:~/a.md", "example.notes", { path: "~/a.md" }));
    list.add(buffer("surface:example.chat", "example.chat"));
    expect(list.byPath("~/a.md")?.id).toBe("file:~/a.md");
    expect(list.ofApp("example.chat").map((b) => b.id)).toEqual(["surface:example.chat"]);
    expect(list.update("file:~/a.md", { modified: true })?.modified).toBe(true);
    expect(list.update("missing", { modified: true })).toBeUndefined();
  });

  it("steps through buffers in a stable order, wrapping around", () => {
    const list = new Buffers();
    for (const [id, app] of [
      ["b", "p2"],
      ["a", "p1"],
      ["c", "p2"],
    ] as const)
      list.add(buffer(id, app));
    expect(list.step("a", 1)?.id).toBe("b");
    expect(list.step("c", 1)?.id).toBe("a");
    expect(list.step("a", -1)?.id).toBe("c");
    expect(list.step(undefined, 1)?.id).toBe("a");
    expect(new Buffers().step(undefined, 1)).toBeUndefined();
  });

  it("asks its guards in turn before buffers go; the first no keeps them", async () => {
    const list = new Buffers();
    list.add(buffer("a", "p1", { modified: true }));
    list.add(buffer("b", "p2"));
    const told: string[] = [];
    const first = async ({ buffers, leaving }: { buffers: { id: string }[]; leaving: string }) => {
      told.push(`${leaving}:${buffers.map((b) => b.id).join(",")}`);
      return leaving === "quit";
    };
    const second = async () => {
      told.push("second");
      return true;
    };
    const off = list.guard(first);
    list.guard(second);
    expect(await list.mayGo("close", { apps: ["p1"] })).toBe(false);
    expect(await list.mayGo("quit")).toBe(true);
    // Nothing goes with a window that shows no buffer: no guard is asked.
    expect(await list.mayGo("close", { apps: ["p3"] })).toBe(true);
    expect(told).toEqual(["close:a", "quit:a,b", "second"]);
    off();
    expect(await list.mayGo("close", { apps: ["p1"] })).toBe(true);
  });

  it("tells listeners about every change", () => {
    const list = new Buffers();
    let changes = 0;
    list.onChange(() => changes++);
    list.add(buffer("a", "p"));
    list.update("a", { name: "A" });
    list.remove("a");
    expect(changes).toBe(3);
  });
});

describe("opener and baseName", () => {
  const rules = [
    { pattern: "**/Makefile", app: "example.make", owner: "example.make" },
    { pattern: "*.md", app: "example.notes", owner: "example.notes" },
    { pattern: "*", app: "example.text", owner: "example.text" },
  ];

  it("asks the rules in order: patterns with a slash see the path, others the name", () => {
    expect(opener(rules, "~/src/Makefile")).toBe("example.make");
    expect(opener(rules, "~/notes/a.md")).toBe("example.notes");
    expect(opener(rules, "~/notes/a.txt")).toBe("example.text");
    expect(opener([], "~/notes/a.md")).toBeUndefined();
  });

  it("names a path by its last part", () => {
    expect(baseName("~/notes/a.md")).toBe("a.md");
    expect(baseName("/tmp/dir/")).toBe("dir");
    expect(baseName("~")).toBe("~");
  });
});

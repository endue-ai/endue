// An archive that changes on disk while it is open is read again (desk.files.revert): the person
// stays where they were in it. Its folders closed, the first row was selected and an archive opened
// inside it was left, every time another program saved it.
import { describe, expect, it } from "vitest";
import { zipOf } from "./fixtures";
import { file, type Handlers, mount, rowNames } from "./harness";

const A = file("~/Downloads/a.zip");
const B = file("~/Downloads/b.zip");
const INNER = [
  { name: "deep/inner.txt", data: "inner\n" },
  { name: "x.txt", data: "x" },
];
const DOCS = [
  { name: "docs/one.md", data: "# One\n" },
  { name: "docs/two.md", data: "# Two\n" },
  { name: "top.txt", data: "top\n" },
];
const NEW = { name: "docs/three.md", data: "# Three\n" };

/** A disk whose files a test changes: the test host's own keeps those it started with. */
const disk = (files: Record<string, Uint8Array>): Handlers => ({
  "fs.read": ({ path, offset = 0, length }) => {
    const bytes = files[path] ?? new Uint8Array();
    const end = length === undefined ? bytes.length : offset + length;
    const content = Buffer.from(bytes.subarray(offset, end)).toString("base64");
    return { content, encoding: "base64", size: bytes.length };
  },
});

describe("an archive that changes on disk", () => {
  it("shows what is there now with its folders open, on the row the person was on", async () => {
    const files = { [A.path]: zipOf(DOCS) };
    const m = await mount({ handlers: disk(files) });
    await m.host.command("desk.files.visit", A);
    m.app.toggle("docs");
    await m.app.select("docs/two.md");
    m.app.mark("top.txt");
    m.view.row = 3;
    files[A.path] = zipOf([...DOCS, NEW]);
    await m.host.command("desk.files.revert", A);
    await m.settle();
    expect(rowNames(m.view)).toEqual(["docs", "one.md", "three.md", "two.md", "top.txt"]);
    expect(m.view.archives.at(-1)).toMatchObject({ selected: "docs/two.md", top: 3 });
    expect(
      m.view.archives
        .at(-1)
        ?.rows.filter((r) => r.marked)
        .map((r) => r.id),
    ).toEqual(["top.txt"]);
    expect(m.view.previews.at(-1)).toMatchObject({ name: "two.md" });
  });

  it("stays in the archive opened inside it, and comes out of one that is gone", async () => {
    const files = { [B.path]: zipOf([{ name: "inner.zip", data: zipOf(INNER) }, NEW]) };
    const m = await mount({ handlers: disk(files) });
    await m.host.command("desk.files.visit", B);
    await m.app.select("inner.zip");
    await m.app.open("inner.zip");
    m.app.toggle("deep");
    await m.app.select("deep/inner.txt");
    files[B.path] = zipOf([
      { name: "inner.zip", data: zipOf([...INNER, { name: "y.txt", data: "y" }]) },
    ]);
    await m.host.command("desk.files.revert", B);
    expect(m.view.archives.at(-1)).toMatchObject({
      levels: ["b.zip", "inner.zip"],
      selected: "deep/inner.txt",
    });
    expect(rowNames(m.view)).toEqual(["deep", "inner.txt", "x.txt", "y.txt"]);
    files[B.path] = zipOf(DOCS);
    await m.host.command("desk.files.revert", B);
    expect(m.view.archives.at(-1)).toMatchObject({ levels: ["b.zip"], selected: "docs" });
  });

  it("not on screen, it comes back as the person left it", async () => {
    const files = { [A.path]: zipOf(DOCS), [B.path]: zipOf([NEW]) };
    const m = await mount({ handlers: disk(files) });
    await m.host.command("desk.files.visit", A);
    m.app.toggle("docs");
    await m.app.select("docs/two.md");
    m.view.row = 2;
    await m.host.command("desk.files.visit", B);
    m.view.row = 0;
    files[A.path] = zipOf([...DOCS, NEW]);
    await m.host.command("desk.files.revert", A);
    expect(m.view.archives.at(-1)).toMatchObject({ buffer: B.buffer });
    await m.host.command("desk.buffers.show", A);
    expect(m.view.archives.at(-1)).toMatchObject({ selected: "docs/two.md", top: 2 });
    expect(rowNames(m.view)).toContain("three.md");
  });

  it("closed while it is read, it does not come back", async () => {
    const files = { [A.path]: zipOf(DOCS) };
    const m = await mount({ handlers: disk(files) });
    await m.host.command("desk.files.visit", A);
    const reverting = m.host.command("desk.files.revert", A);
    await m.host.command("desk.buffers.closed", A);
    await reverting;
    expect(m.view.archives.at(-1)).toBeNull();
  });
});

// Previews while the person moves through the tree: the rows passed over are not read, and a read
// that another replaces stops decoding instead of running to its end.
import { Input } from "@endue-ai/formats/codecs/input.js";
import { describe, expect, it, vi } from "vitest";
import { openArchive } from "../ui/formats/index.js";
import { streamedArchive } from "../ui/formats/streamed.js";
import { memorySource } from "../ui/source.js";
import { fixture, noise, zipOf } from "./fixtures";
import { file, mount, READ } from "./harness";

const PATH = "~/Downloads/rows.zip";
const ROWS = ["a.txt", "b.txt", "c.txt", "d.txt", "e.txt"];

describe("moving through the tree", () => {
  it("reads the row the person stops at, not the ones they pass", async () => {
    const { host, app, view, settle } = await mount({
      files: { [PATH]: zipOf(ROWS.map((name) => ({ name, data: name }))) },
      grants: [READ("~/Downloads")],
    });
    await host.command("desk.files.visit", file(PATH));
    await settle();
    view.progresses.length = 0;
    await Promise.all(ROWS.map((name) => app.select(name)));
    const read = new Set(view.progresses.flatMap((p) => (p ? [p.label] : [])));
    expect([...read]).toEqual(["Reading e.txt"]);
    expect(view.previews.at(-1)).toMatchObject({ name: "e.txt" });
  });
});

describe("a read that is cancelled", () => {
  const aborted = expect.objectContaining({ name: "AbortError" });

  it("stops pulling a stream on the way to its entry", async () => {
    let pulls = 0;
    const stop = new AbortController();
    const open = () =>
      new Input(async () => {
        if (++pulls === 3) stop.abort();
        return pulls < 1000 ? new Uint8Array(1024) : null;
      });
    const entry = { path: "deep.txt", kind: "file" as const, size: 10, start: 500 * 1024 };
    const archive = await streamedArchive("tar", open, async function* () {
      yield entry;
    });
    await expect(archive.read(entry, 10, { signal: stop.signal })).rejects.toEqual(aborted);
    expect(pulls).toBe(3);
    const visit = vi.fn();
    const each = archive.each?.([entry], visit, { signal: stop.signal });
    await expect(each).rejects.toEqual(aborted);
    expect(visit).not.toHaveBeenCalled();
  });

  it.each([
    ["a ZIP entry", zipOf([{ name: "data.bin", data: noise(5000), deflate: true }]), "x.zip"],
    ["a 7z block", fixture("solid.7z"), "solid.7z"],
    ["one stream", fixture("hello.txt.gz"), "hello.txt.gz"],
  ])("stops decoding %s", async (_what, bytes, name) => {
    const archive = await openArchive(memorySource(bytes), name);
    const entry = archive.entries.find((e) => e.kind === "file" && e.size !== 0);
    if (!entry) throw new Error("no file in it");
    const read = archive.read(entry, undefined, { signal: AbortSignal.abort() });
    await expect(read).rejects.toEqual(aborted);
  });
});

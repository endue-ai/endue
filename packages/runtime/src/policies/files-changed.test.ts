import type { AppManifest } from "@endue-ai/bridge";
import { describe, expect, it, vi } from "vitest";
import { browserCore } from "../bridge/core";
import { PolicyHub } from "../hub";
import { installBuffers } from "./buffers";
import type { DeskContext } from "./context";
import { installFiles } from "./files";

const NOTES = "test.notes";
const PATH = "~/notes/a.md";
const ID = `file:${PATH}`;

/** desk.files over a notes app with one open file, whose reloads wait until the test ends them. */
async function desk() {
  const manifests: AppManifest[] = [
    { id: "desk.files", kind: "policy", version: "0.1.0" },
    { id: "desk.buffers", kind: "policy", version: "0.1.0" },
    {
      id: NOTES,
      kind: "ui",
      version: "0.1.0",
      entry: "ui/index.html",
      contributes: { files: [{ pattern: "*.md", app: NOTES }] },
    },
  ];
  const core = browserCore({ manifests });
  const hub = new PolicyHub(core.client);
  /** Every reload asked for, as what ends it: `true` well, `false` failing. */
  const reloads: Array<(ok: boolean) => void> = [];
  const request = async (_app: string, command: string) => {
    if (command !== "desk.files.revert") return null;
    return new Promise((resolve, reject) =>
      reloads.push((ok) => (ok ? resolve(null) : reject(new Error("no such file")))),
    );
  };
  const ctx = {
    hub,
    bridge: core.client,
    surfaces: { show: vi.fn() },
    request,
    mounted: () => true,
    launch: async () => {},
    whenReady: async () => {},
    unmount: vi.fn(),
  } as unknown as DeskContext;
  const buffers = installBuffers(ctx, { focus: vi.fn() });
  const notices: string[] = [];
  installFiles(ctx, buffers, (input) => void notices.push(input.title));
  hub.apply(core.apps);
  await hub.commands.settled();
  await hub.commands.run("desk.files.open", { path: PATH });
  const changed = () => hub.commands.run("desk.files.changed", { path: PATH });
  /** End the reload that runs, and see what follows. */
  const end = async (ok = true) => {
    reloads.at(-1)?.(ok);
    await new Promise((resolve) => setTimeout(resolve, 0));
  };
  return { changed, reloads, end, notices, list: buffers.buffers };
}

describe("an open file that changes on disk", () => {
  it("reloads once for the first change and once for all that came meanwhile", async () => {
    const d = await desk();
    const changes = Array.from({ length: 20 }, d.changed);
    await vi.waitFor(() => expect(d.reloads).toHaveLength(1));
    await d.end();
    expect(d.reloads).toHaveLength(2);
    await d.end();
    expect(d.reloads).toHaveLength(2);
    expect(await Promise.all(changes)).toEqual(Array(20).fill("reloaded"));
    expect(d.notices).toEqual(["Reloaded a.md"]);

    // The next change begins anew.
    const next = d.changed();
    await vi.waitFor(() => expect(d.reloads).toHaveLength(3));
    await d.end();
    expect(await next).toBe("reloaded");
    expect(d.notices).toHaveLength(2);
  });

  it("never reloads over edits made while it reloaded, and asks instead", async () => {
    const d = await desk();
    const changes = [d.changed(), d.changed(), d.changed()];
    await vi.waitFor(() => expect(d.reloads).toHaveLength(1));
    d.list.update(ID, { modified: true });
    await d.end();
    // No palette to ask with: the open version is kept.
    expect(await Promise.all(changes)).toEqual(["kept", "reloaded", "reloaded"]);
    expect(d.reloads).toHaveLength(1);
    expect(d.list.get(ID)?.modified).toBe(true);
    expect(d.notices).toEqual(["a.md changed on disk"]);
  });

  it("reads a file that was gone for a moment again when it is back", async () => {
    const d = await desk();
    const changes = [d.changed(), d.changed()];
    await vi.waitFor(() => expect(d.reloads).toHaveLength(1));
    await d.end(false);
    await d.end();
    expect(await Promise.all(changes)).toEqual(["reloaded", "reloaded"]);
    expect(d.notices).toEqual(["Reloaded a.md"]);
  });

  it("says so when the last reload failed, and the next change tries again", async () => {
    const d = await desk();
    const change = d.changed();
    await vi.waitFor(() => expect(d.reloads).toHaveLength(1));
    await Promise.all([expect(change).rejects.toThrow("no such file"), d.end(false)]);
    expect(d.notices).toEqual([]);
    void d.changed();
    await vi.waitFor(() => expect(d.reloads).toHaveLength(2));
  });

  it("stops when the buffer closes", async () => {
    const d = await desk();
    const changes = [d.changed(), d.changed()];
    await vi.waitFor(() => expect(d.reloads).toHaveLength(1));
    d.list.remove(ID);
    await d.end();
    expect(await Promise.all(changes)).toEqual(["not open", "reloaded"]);
    expect(d.reloads).toHaveLength(1);
    expect(d.notices).toEqual([]);
  });
});

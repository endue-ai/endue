import { afterEach, describe, expect, it, vi } from "vitest";
import { createSearch, FOLDER, folderOf, openSearchHit, searchEntry } from "../ui/search.js";
import { say } from "./say";

const deferred = () => {
  let resolve!: (v: unknown) => void;
  const promise = new Promise((done) => {
    resolve = done;
  });
  return { promise, resolve };
};
afterEach(() => vi.useRealTimers());
describe("global search", () => {
  it("debounces and ignores old replies, including after closing", async () => {
    vi.useFakeTimers();
    const old = deferred();
    const current = deferred();
    const call = vi.fn((method, { query }) =>
      method === "search.system"
        ? Promise.resolve({ hits: [] })
        : query === "old"
          ? old.promise
          : current.promise,
    );
    const update = vi.fn();
    const search = createSearch({ call }, update, vi.fn());
    search.query("o");
    search.query("old");
    await vi.advanceTimersByTimeAsync(120);
    search.query("new");
    await vi.advanceTimersByTimeAsync(120);
    current.resolve({ hits: [{ id: "new" }] });
    await Promise.resolve();
    expect(update).toHaveBeenCalledWith("apps", [{ id: "new" }]);
    old.resolve({ hits: [{ id: "old" }] });
    await Promise.resolve();
    expect(update).not.toHaveBeenCalledWith("apps", [{ id: "old" }]);
    search.query("closed");
    search.cancel();
    await vi.advanceTimersByTimeAsync(120);
    expect(call.mock.calls.filter(([, p]) => p.query === "closed")).toHaveLength(0);
  });

  it("says which search did not answer and why, until it answers or the palette closes", async () => {
    vi.useFakeTimers();
    let broken = true;
    const call = vi.fn((method: string) =>
      method === "search.system" && broken
        ? Promise.reject(Object.assign(new Error("index offline"), { code: "io_error" }))
        : Promise.resolve({ hits: [] }),
    );
    const status = vi.fn();
    const search = createSearch({ call }, vi.fn(), status, vi.fn(), say);
    const typed = async (query: string) => {
      search.query(query);
      await vi.advanceTimersByTimeAsync(121);
    };
    const failed = { text: say("error.system"), error: { code: "io_error" }, tone: "warning" };
    await typed("report");
    expect(status).toHaveBeenLastCalledWith(expect.objectContaining({ text: failed.text }));
    expect(status.mock.lastCall?.[0]).toMatchObject(failed);
    // Typing on keeps what it says, so the box does not jump at every key.
    search.query("reports");
    expect(status.mock.lastCall?.[0]).toMatchObject(failed);
    broken = false;
    await vi.advanceTimersByTimeAsync(121);
    expect(status).toHaveBeenLastCalledWith("");
    broken = true;
    await typed("report");
    search.cancel();
    search.query("");
    expect(status).toHaveBeenLastCalledWith("");
  });

  it("keeps only the latest queued OS search while the index is busy", async () => {
    vi.useFakeTimers();
    const slow = deferred();
    const call = vi.fn((method, { query }) =>
      method === "search.system" && query === "first"
        ? slow.promise
        : Promise.resolve({ hits: [] }),
    );
    const search = createSearch({ call }, vi.fn(), vi.fn());
    for (const q of ["first", "second", "third"]) {
      search.query(q);
      await vi.advanceTimersByTimeAsync(120);
    }
    slow.resolve({ hits: [] });
    await vi.advanceTimersByTimeAsync(1);
    expect(call.mock.calls.filter(([m]) => m === "search.system").map(([, p]) => p.query)).toEqual([
      "first",
      "third",
    ]);
  });

  it("launches the owner then opens its document, and refuses another provider's command", async () => {
    const run = vi.fn().mockResolvedValue(undefined);
    const list = vi.fn().mockResolvedValue([{ id: "notes.open", provider: "notes" }]);
    const ctx = { commands: { run, list }, bridge: { call: vi.fn() } };
    const hit = { kind: "document", app: "notes", command: "notes.open", args: { note: "7" } };
    await openSearchHit(ctx, hit, say);
    expect(run.mock.calls).toEqual([
      ["desk.apps.open", { app: "notes", waitForReady: true }],
      ["notes.open", { note: "7" }],
    ]);
    list.mockResolvedValue([{ id: "notes.open", provider: "impostor" }]);
    await expect(openSearchHit(ctx, hit, say)).rejects.toThrow("no longer available");
    expect(run.mock.calls.filter(([id]) => id === "notes.open")).toHaveLength(1);
    await openSearchHit(ctx, { kind: "file", id: "os:1" }, say);
    expect(ctx.bridge.call).toHaveBeenCalledWith("search.open", {
      id: "os:1",
      scope: { permission: "search:system" },
    });
  });
});

it("distinguishes a Desk app from a system app with the same name", () => {
  const title = "Terminal";
  expect(searchEntry({ title, kind: "app", app: "endue.terminal" }, say).detail).toBe(
    "Desk app · endue.terminal",
  );
  expect(
    searchEntry({ title, kind: "application", detail: "/Applications/Terminal.app" }, say).detail,
  ).toBe("System app · /Applications");
});

describe("an OS result's row", () => {
  it("shows the folder, home as ~, and a long one by its end, so files of one name differ", () => {
    const root = "/fixtures/long-workspace/examples/projects/endue";
    const details = [`${root}/docs/i18n/ko/README.md`, `${root}/docs/i18n/ja/README.md`].map(
      (path) =>
        searchEntry({ id: path, kind: "file", title: "README.md", detail: path }, say).detail,
    );
    expect(details).toEqual([
      "File · …/projects/endue/docs/i18n/ko",
      "File · …/projects/endue/docs/i18n/ja",
    ]);
    expect(details.every((detail) => detail.length <= "File · ".length + FOLDER)).toBe(true);
    expect(folderOf("/Users/endue/notes/a.md")).toBe("~/notes");
    expect(folderOf("/home/endue/a.md")).toBe("~");
    expect(folderOf(String.raw`C:\Users\endue\Downloads\a.txt`)).toBe(String.raw`~\Downloads`);
    expect(folderOf("/a.txt")).toBe("/");
    expect(folderOf("/System/Applications/Utilities/Terminal.app")).toBe(
      "/System/Applications/Utilities",
    );
  });
});

import { describe, expect, it, vi } from "vitest";
import { StubError } from "../../../packages/bridge/src/index";
import { autosaves, createShelf, fileNameOf, type Shelved } from "../ui/shelf.js";
import { disk, type Mounted, mount, NOTES_READ, NOTES_WRITE, note } from "./harness";

/** A recording shelf view. */
function shelfView() {
  const lists: Array<{ items: Shelved[]; current: string | undefined; filter: string }> = [];
  const marks: Array<string | undefined> = [];
  const confirms: boolean[] = [];
  const failures: unknown[] = [];
  return {
    lists,
    marks,
    confirms,
    failures,
    failed: (error: unknown) => void failures.push(error),
    mark: (current: string | undefined) => void marks.push(current),
    list: (items: Shelved[], current: string | undefined, filter: string) =>
      lists.push({ items, current, filter }),
    confirming: (on: boolean) => confirms.push(on),
  };
}

/** Notes over a disk with the shelf beside it, desk.files.open visiting the file as the desk does. */
async function shelved(files: Record<string, string>, times: Record<string, string> = {}) {
  let m: Mounted | undefined;
  m = await mount({
    handlers: {
      ...disk(files, { times }),
      "fs.rename": ({ from, to }) => {
        files[to] = files[from] ?? "";
        delete files[from];
        return { crossedDevices: false };
      },
      "fs.trash": ({ path }) => {
        delete files[path];
        return {};
      },
    },
    commands: {
      "desk.files.open": async (args) => {
        const { path } = args as { path: string };
        await m?.host.command("desk.files.visit", note(path));
        return note(path).buffer;
      },
      "desk.buffers.close": async (args) => {
        const { id } = args as { id: string };
        await m?.host.command("desk.buffers.closed", { buffer: id });
      },
    },
  });
  const view = shelfView();
  // Timers the test runs by hand: the test host's own settling keeps the real ones.
  const due: Array<() => void> = [];
  const timers = {
    set: ((run: () => void) => due.push(run)) as unknown as typeof setTimeout,
    clear: (() => {}) as typeof clearTimeout,
  };
  const shelf = createShelf(m.ctx, m.app, m.app.library, view, { timers });
  // The note on screen also shows its place on the shelf, as main.js wires it.
  const { note: shown } = m.view;
  m.view.note = (model) => {
    shown(model);
    shelf.shown();
  };
  const tick = () => {
    for (const run of due.splice(0)) run();
  };
  return { m, view, shelf, tick };
}

describe("names", () => {
  it("adds .md, keeps .md and .txt, and refuses an empty name", () => {
    expect(fileNameOf(" ideas ")).toBe("ideas.md");
    expect(fileNameOf("todo.txt")).toBe("todo.txt");
    expect(fileNameOf("a/b")).toBe("a-b.md");
    expect(fileNameOf("  ")).toBe("");
  });
  it("auto-saves only notes in ~/Notes", () => {
    expect(autosaves("~/Notes/a.md")).toBe(true);
    expect(autosaves("~/Documents/a.md")).toBe(false);
  });
});

describe("the shelf", () => {
  it("says why the notes could not be read, and keeps the ones it listed", async () => {
    const { view, shelf, m } = await shelved({ "~/Notes/a.md": "# A\n" });
    await shelf.refresh();
    expect(view.failures).toEqual([undefined]);
    const read = vi.spyOn(m.app.library, "shelved");
    read.mockRejectedValueOnce(new StubError("permission_denied", "fs:read over ~/Notes"));
    await shelf.refresh();
    expect(view.failures.at(-1)).toMatchObject({ code: "permission_denied" });
    expect(view.lists).toHaveLength(1);
    expect(view.lists[0]?.items.map((item) => item.name)).toEqual(["a.md"]);
    await shelf.refresh();
    expect(view.failures.at(-1)).toBeUndefined();
  });

  it("lists ~/Notes newest first, titled by the first line, and narrows by the filter", async () => {
    const { view, shelf, m } = await shelved(
      { "~/Notes/a.md": "# Groceries\nmilk", "~/Notes/b.md": "Meeting notes" },
      { "~/Notes/a.md": "2026-11-01T09:00:00Z", "~/Notes/b.md": "2026-11-02T09:00:00Z" },
    );
    await shelf.refresh();
    expect(view.lists.at(-1)?.items.map((i) => [i.name, i.title])).toEqual([
      ["b.md", "Meeting notes"],
      ["a.md", "Groceries"],
    ]);
    expect(m.params("fs.watch").at(-1)).toEqual({
      path: "~/Notes",
      recursive: true,
      scope: NOTES_READ,
    });
    shelf.filter("groc");
    expect(view.lists.at(-1)?.items.map((i) => i.name)).toEqual(["a.md"]);
  });

  it("saves a note in ~/Notes once typing pauses, and clears the desk's unsaved mark", async () => {
    const files = { "~/Notes/a.md": "one" };
    const { m, shelf, tick } = await shelved(files);
    await m.host.command("desk.files.visit", note("~/Notes/a.md"));
    m.app.edit("one two");
    shelf.typed();
    expect(files["~/Notes/a.md"]).toBe("one");
    tick();
    await vi.waitFor(() => expect(files["~/Notes/a.md"]).toBe("one two"));
    await m.settle();
    expect(m.ran("desk.buffers.update").at(-1)).toEqual({
      id: "file:~/Notes/a.md",
      modified: false,
    });
  });

  it("draws the list again only when what it says changed, and lists only the folder saved in", async () => {
    const files: Record<string, string> = { "~/Notes/a.md": "one" };
    for (let i = 0; i < 9; i++) files[`~/Notes/${i}/n.md`] = "other";
    const times = Object.fromEntries(Object.keys(files).map((f) => [f, "2026-11-01T09:00:00Z"]));
    const { m, shelf, view, tick } = await shelved(files, times);
    await shelf.refresh();
    await m.host.command("desk.files.visit", note("~/Notes/a.md"));
    expect(view.marks).toEqual(["~/Notes/a.md"]);
    const calls = () => ({
      lists: view.lists.length,
      folders: m.params("fs.list").length,
      reads: m.params("fs.read").length,
    });
    /** Type, pause, and see what that took once the shelf is quiet again. */
    const typeAndSave = async (text: string, minute: number) => {
      const before = calls();
      times["~/Notes/a.md"] = `2026-11-01T09:${minute}:00Z`;
      for (let i = 1; i <= text.length; i++) m.app.edit(text.slice(0, i));
      shelf.typed();
      for (let i = 0; i < 2; i++) {
        tick();
        await m.settle();
      }
      expect(files["~/Notes/a.md"]).toBe(text);
      const after = calls();
      return {
        lists: after.lists - before.lists,
        folders: after.folders - before.folders,
        reads: after.reads - before.reads,
      };
    };
    expect(await typeAndSave("two words", 10)).toEqual({ lists: 1, folders: 1, reads: 1 });
    expect(await typeAndSave("two words more", 20)).toEqual({ lists: 1, folders: 1, reads: 1 });
    expect(view.lists.at(-1)?.items[0]).toMatchObject({ title: "two words more" });
    expect(view.marks).toHaveLength(1);
    // The watch tells of the save too: the folder is listed, and the shelf says the same.
    const before = calls();
    m.host.emit({
      event: "fs.changed",
      data: { watchId: "w1", path: "~/Notes/a.md", change: "modified" },
    });
    tick();
    await m.settle();
    expect(calls()).toEqual({ ...before, folders: before.folders + 1 });
  });

  it("switches away from an edited outside note without writing or asking", async () => {
    const source = "/outside/a.md";
    const files = { [source]: "on disk", "~/Notes/b.md": "another note" };
    const { m, shelf } = await shelved(files);
    await m.host.command("desk.files.visit", note(source));
    m.app.edit("unsaved typing");
    await shelf.open("~/Notes/b.md");
    expect(files[source]).toBe("on disk");
    expect(m.params("fs.write")).toEqual([]);
    expect(m.params("perm.request")).toEqual([]);
    await m.host.command("desk.buffers.show", { buffer: note(source).buffer });
    expect(m.app.current()).toMatchObject({ path: source, modified: true });
  });

  it("can show, rename and trash a named library note through agent commands", async () => {
    const files = { "~/Notes/a.md": "note" } as Record<string, string>;
    const { m } = await shelved(files);
    await expect(m.host.command("endue.notes.show", { path: "a.md" })).resolves.toMatchObject({
      path: "~/Notes/a.md",
    });
    await expect(
      m.host.command("endue.notes.rename", { path: "a.md", name: "renamed" }),
    ).resolves.toMatchObject({ path: "~/Notes/renamed.md" });
    expect(files).toEqual({ "~/Notes/renamed.md": "note" });
    await expect(
      m.host.command("endue.notes.trash", { path: "renamed.md" }),
    ).resolves.toMatchObject({ path: "~/Notes/renamed.md" });
    expect(files).toEqual({});
  });

  it("renames the note on screen, opens it under the new name and closes the old buffer", async () => {
    const files: Record<string, string> = { "~/Notes/a.md": "text" };
    const { m, shelf } = await shelved(files);
    await m.host.command("desk.files.visit", note("~/Notes/a.md"));
    await shelf.rename("ideas");
    expect(m.params("fs.rename")).toEqual([
      { from: "~/Notes/a.md", to: "~/Notes/ideas.md", scope: NOTES_WRITE },
    ]);
    expect(files).toEqual({ "~/Notes/ideas.md": "text" });
    expect(m.app.current()?.path).toBe("~/Notes/ideas.md");
    expect(m.ran("desk.buffers.close")).toEqual([{ id: "file:~/Notes/a.md" }]);
  });

  it("deletes only on the second press, to the Trash", async () => {
    const files: Record<string, string> = { "~/Notes/a.md": "text" };
    const { m, shelf, view } = await shelved(files);
    await m.host.command("desk.files.visit", note("~/Notes/a.md"));
    await shelf.remove();
    expect(view.confirms).toEqual([true]);
    expect(m.params("fs.trash")).toEqual([]);
    expect(files["~/Notes/a.md"]).toBe("text");
    await shelf.remove();
    expect(m.params("fs.trash")).toEqual([{ path: "~/Notes/a.md", scope: NOTES_WRITE }]);
    expect(files).toEqual({});
    expect(m.ran("desk.buffers.close")).toEqual([{ id: "file:~/Notes/a.md" }]);
    expect(m.app.current()).toBeUndefined();
  });

  it("keeping_the_note_ends_the_wait_and_the_next_delete_asks_again", async () => {
    const files: Record<string, string> = { "~/Notes/a.md": "text" };
    const { m, shelf, view } = await shelved(files);
    await m.host.command("desk.files.visit", note("~/Notes/a.md"));
    // Nothing waits: keeping does nothing.
    shelf.keep();
    expect(view.confirms).toEqual([]);
    await shelf.remove();
    shelf.keep();
    expect(view.confirms).toEqual([true, false]);
    // Kept twice is kept once.
    shelf.keep();
    expect(view.confirms).toEqual([true, false]);
    // The next Delete is a first press again, not the one that confirms.
    await shelf.remove();
    expect(view.confirms).toEqual([true, false, true]);
    expect(m.params("fs.trash")).toEqual([]);
    expect(files["~/Notes/a.md"]).toBe("text");
  });

  it("undo_after_delete_writes_the_note_back_and_opens_it", async () => {
    const files: Record<string, string> = { "~/Notes/a.md": "text" };
    const { m, shelf } = await shelved(files);
    await m.host.command("desk.files.visit", note("~/Notes/a.md"));
    await shelf.remove();
    await shelf.remove();
    expect(m.view.statuses.at(-1)).toBe("a.md was moved to the Trash.");
    expect(m.view.acts.at(-1)?.label).toBe("Undo");
    m.view.acts.at(-1)?.run();
    await vi.waitFor(() => expect(m.view.statuses.at(-1)).toBe("a.md is back."));
    expect(files["~/Notes/a.md"]).toBe("text");
    expect(m.app.current()?.path).toBe("~/Notes/a.md");
  });

  it("undo_refuses_when_the_name_was_taken_since", async () => {
    const files: Record<string, string> = { "~/Notes/a.md": "text" };
    const { m, shelf } = await shelved(files);
    await m.host.command("desk.files.visit", note("~/Notes/a.md"));
    await shelf.remove();
    await shelf.remove();
    files["~/Notes/a.md"] = "someone else's";
    m.view.acts.at(-1)?.run();
    await vi.waitFor(() =>
      expect(m.view.statuses.at(-1)).toBe("a.md is there again; nothing was restored."),
    );
    expect(files["~/Notes/a.md"]).toBe("someone else's");
  });
});

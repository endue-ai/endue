// @vitest-environment jsdom
// Eris makes apps and sketches with the desk's own tools (ADR 0807): app.save with a valid request,
// the window opened, the ids she made kept, only hers changed or removed, Undo of a new app and of
// a change, and a temporary sketch kept for good without its files given again. She reads and
// changes part of one she made against the version she read, and goes back by a new version
// (#1935); the fake core raises versions and keeps the earlier ones as app.save does.
import { describe, expect, it } from "vitest";
import app from "../../../../specs/app/v0/app.schema.json";
import contributes from "../../../../specs/app/v0/contributes.schema.json";
import permission from "../../../../specs/app/v0/permission.schema.json";
import apps from "../../../../specs/bridge/v0/apps.schema.json";
import bridge from "../../../../specs/bridge/v0/bridge.schema.json";
import { type SchemaDocument, Schemas } from "../propose/schema";
import { EDIT, KEEP, MADE_KEY, MAKE, READ, REMOVE, SKETCH } from "./commands";
import { desk, type File } from "./fixtures";

const SAVE = `${apps.$id}#/$defs/AppSaveParams`;
const schemas = () =>
  new Schemas([app, contributes, permission, apps, bridge] as unknown as SchemaDocument[]);

describe("Eris makes apps with the desk's tools", () => {
  it("make saves a local UI app the spec accepts, opens it, keeps its id and says so with Undo", async () => {
    const d = desk([{ id: "local.todo-list" }]);
    const made = await d.run(MAKE, {
      name: "Todo list",
      id: "todo-list",
      template: "checklist",
      data: { items: ["Milk"] },
    });
    // The id the desk held already is not taken over.
    expect(made).toMatchObject({ app: "local.todo-list-2", changed: false, opened: true });
    const [save] = d.saves();
    expect(schemas().validate(save, SAVE)).toEqual([]);
    expect(save).toMatchObject({ manifest: { id: "local.todo-list-2", kind: "ui" } });
    expect(save?.temporary).toBeUndefined();
    expect(d.ran).toContainEqual(["desk.apps.open", { app: "local.todo-list-2" }]);
    expect(d.store[MADE_KEY]).toEqual(["local.todo-list-2"]);
    expect(d.notices[0]).toMatchObject({
      title: "Eris made the app Todo list. It is in the launcher.",
      actions: [
        { command: REMOVE, args: { app: "local.todo-list-2", undo: true, changed: false } },
      ],
    });

    // Undo of a new app removes it, and it is hers no more.
    await d.run(REMOVE, { args: {}, result: made });
    expect(d.calls).toContainEqual([
      "app.remove",
      { app: "local.todo-list-2", scope: { permission: "app:manage" } },
    ]);
    expect(d.store[MADE_KEY]).toEqual([]);
  });

  it("changes only an app she made, and Undo of a change brings the earlier version back", async () => {
    const d = desk([{ id: "local.mine" }]);
    await expect(
      d.run(MAKE, { name: "Mine", app: "local.mine", html: "<p>x</p>" }),
    ).rejects.toThrow(/not an app Eris made/);
    await expect(d.run(REMOVE, { app: "local.mine" })).rejects.toThrow(/not an app Eris made/);

    await d.run(MAKE, { name: "Board", html: "<p>one</p>" });
    const changed = await d.run(MAKE, { name: "Board", app: "local.board", html: "<p>two</p>" });
    expect(changed).toMatchObject({ app: "local.board", changed: true });
    await d.run(REMOVE, { args: {}, result: changed });
    const last = d.saves().at(-1) as { files: Array<{ text: string }> };
    expect(last.files[0]?.text).toContain("<p>one</p>");
    expect(d.installed.has("local.board")).toBe(true);
  });

  it("a sketch is a temporary app in a window, and keep keeps it for good under a new name", async () => {
    const d = desk();
    const shown = (await d.run(SKETCH, {
      title: "Commits",
      html: "<svg viewBox='0 0 10 10'><circle r='4' cx='5' cy='5'/></svg>",
    })) as { sketch: string };
    expect(shown.sketch).toMatch(/^local\.sketch-commits-[a-z0-9]+$/);
    expect(d.saves()[0]).toMatchObject({ temporary: true, manifest: { icon: "sparkle" } });
    expect(d.ran).toContainEqual(["desk.apps.open", { app: shown.sketch }]);
    // Hers to remove while temporary, though not on her list.
    expect(d.store[MADE_KEY]).toBeUndefined();

    const kept = await d.run(KEEP, { name: "Commits this week" });
    expect(kept).toMatchObject({ app: shown.sketch, name: "Commits this week", kept: true });
    const keep = d.saves().at(-1) as Record<string, unknown>;
    expect(keep.files).toBeUndefined();
    expect(keep.temporary).toBeUndefined();
    expect(keep.manifest).toMatchObject({ name: "Commits this week" });
    expect(d.store[MADE_KEY]).toEqual([shown.sketch]);
    await expect(d.run(KEEP, { sketch: shown.sketch })).rejects.toThrow(/not a sketch/);
  });

  it("keep with no sketch shown says so", async () => {
    const d = desk();
    await expect(d.run(KEEP, {})).rejects.toThrow(/no sketch/);
  });
});

describe("Eris keeps editing an app she made", () => {
  const html = (save: Record<string, unknown> | undefined) =>
    ((save?.files as File[] | undefined) ?? [])[0]?.text ?? "";

  it("reads only her apps, at the current version or a kept one", async () => {
    const d = desk([{ id: "local.mine", manifest: { version: "0.1.0" }, files: [] }]);
    await expect(d.run(READ, { app: "local.mine" })).rejects.toThrow(/not an app Eris made/);
    await d.run(MAKE, { name: "Board", html: "<p>one</p>" });
    const read = (await d.run(READ, { app: "local.board" })) as Record<string, unknown>;
    expect(read).toMatchObject({
      app: "local.board",
      name: "Board",
      version: "0.1.0",
      versions: [],
    });
    expect((read.files as File[])[0]).toMatchObject({ path: "index.html" });
    expect((read.files as File[])[0]?.text).toContain("<p>one</p>");
    expect(d.calls).toContainEqual([
      "app.source",
      { app: "local.board", scope: { permission: "app:manage" } },
    ]);
    await d.run(MAKE, { name: "Board", app: "local.board", html: "<p>two</p>" });
    const old = (await d.run(READ, { app: "local.board", version: "0.1.0" })) as {
      version: string;
      files: File[];
    };
    expect(old.version).toBe("0.1.0");
    expect(old.files[0]?.text).toContain("<p>one</p>");
    await expect(d.run(READ, {})).rejects.toThrow(/app/);
  });

  it("changes part of the version she read, and Undo brings the one before back as a newer one", async () => {
    const d = desk();
    await d.run(MAKE, { name: "Board", html: "<p>one</p><p>keep</p>" });
    const edited = await d.run(EDIT, {
      app: "local.board",
      version: "0.1.0",
      edits: [{ find: "<p>one</p>", replace: "<p>two</p>" }],
    });
    expect(edited).toMatchObject({
      app: "local.board",
      version: "0.1.1",
      previous: "0.1.0",
      changed: true,
    });
    const saved = d.saves().at(-1);
    expect(html(saved)).toContain("<p>two</p><p>keep</p>");
    expect(saved?.manifest).toMatchObject({ id: "local.board", name: "Board" });
    expect(saved?.temporary).toBeUndefined();
    expect(d.ran).toContainEqual(["desk.apps.open", { app: "local.board" }]);
    expect(d.notices.at(-1)).toMatchObject({
      title: "Eris changed the app Board.",
      actions: [
        {
          command: REMOVE,
          args: { app: "local.board", undo: true, changed: true, version: "0.1.0" },
        },
      ],
    });

    const undone = await d.run(REMOVE, { args: {}, result: edited });
    expect(undone).toMatchObject({ app: "local.board", version: "0.1.2", restored: "0.1.0" });
    expect(html(d.saves().at(-1))).toContain("<p>one</p><p>keep</p>");
    expect(d.installed.has("local.board")).toBe(true);
    expect(d.installed.get("local.board")?.versions?.map((v) => v.manifest.version)).toEqual([
      "0.1.1",
      "0.1.0",
    ]);
  });

  it("saves nothing when the app moved on, a text is missing or found twice, or it is not hers", async () => {
    const d = desk([{ id: "local.mine", manifest: { version: "0.1.0" }, files: [] }]);
    await d.run(MAKE, { name: "Board", html: "<p>one</p><p>two</p>" });
    await d.run(EDIT, {
      app: "local.board",
      version: "0.1.0",
      edits: [{ find: "<p>one</p>", replace: "<p>1</p>" }],
    });
    const before = d.saves().length;
    await expect(
      d.run(EDIT, {
        app: "local.board",
        version: "0.1.0",
        edits: [{ find: "<p>two</p>", replace: "<p>2</p>" }],
      }),
    ).rejects.toThrow(/0\.1\.1.*read it again/i);
    await expect(
      d.run(EDIT, {
        app: "local.board",
        version: "0.1.1",
        edits: [{ find: "<p>three</p>", replace: "" }],
      }),
    ).rejects.toThrow(/not in index\.html/);
    await expect(
      d.run(EDIT, {
        app: "local.board",
        version: "0.1.1",
        edits: [{ find: "<p>", replace: "<p class=x>" }],
      }),
    ).rejects.toThrow(/times/);
    await expect(
      d.run(EDIT, { app: "local.mine", version: "0.1.0", edits: [{ find: "a", replace: "b" }] }),
    ).rejects.toThrow(/not an app Eris made/);
    await expect(
      d.run(EDIT, { app: "local.board", edits: [{ find: "a", replace: "b" }] }),
    ).rejects.toThrow(/version/);
    expect(d.saves()).toHaveLength(before);
  });

  it("goes back by saving an earlier version's files as the newest", async () => {
    const d = desk();
    await d.run(MAKE, { name: "Board", html: "<p>one</p>" });
    for (const [from, to, version] of [
      ["one", "two", "0.1.0"],
      ["two", "three", "0.1.1"],
    ]) {
      await d.run(EDIT, {
        app: "local.board",
        version,
        edits: [{ find: `<p>${from}</p>`, replace: `<p>${to}</p>` }],
      });
    }
    const back = await d.run(EDIT, { app: "local.board", restore: "0.1.0" });
    expect(back).toMatchObject({
      app: "local.board",
      version: "0.1.3",
      restored: "0.1.0",
      previous: "0.1.2",
    });
    expect(html(d.saves().at(-1))).toContain("<p>one</p>");
    expect(d.notices.at(-1)).toMatchObject({
      title: "Eris brought back version 0.1.0 of Board.",
      actions: [
        {
          command: REMOVE,
          args: { app: "local.board", undo: true, changed: true, version: "0.1.2" },
        },
      ],
    });
    const read = (await d.run(READ, { app: "local.board" })) as { versions: string[] };
    expect(read.versions).toEqual(["0.1.2", "0.1.1", "0.1.0"]);
    await expect(d.run(EDIT, { app: "local.board", restore: "0.0.9" })).rejects.toThrow(/0\.0\.9/);
    await expect(
      d.run(EDIT, {
        app: "local.board",
        restore: "0.1.0",
        version: "0.1.3",
        edits: [{ find: "a", replace: "b" }],
      }),
    ).rejects.toThrow(/either/);
  });

  it("a change by make carries the version before, so Undo works from the notice", async () => {
    const d = desk();
    await d.run(MAKE, { name: "Board", html: "<p>one</p>" });
    const changed = await d.run(MAKE, { name: "Board", app: "local.board", html: "<p>two</p>" });
    expect(changed).toMatchObject({ changed: true, version: "0.1.1", previous: "0.1.0" });
    const actions = d.notices.at(-1)?.actions as Array<{ command: string; args: unknown }>;
    const undo = actions[0];
    expect(undo?.args).toEqual({ app: "local.board", undo: true, changed: true, version: "0.1.0" });
    await d.run(REMOVE, undo?.args);
    expect(html(d.saves().at(-1))).toContain("<p>one</p>");
  });

  it("an edited sketch stays a temporary sketch", async () => {
    const d = desk();
    const shown = (await d.run(SKETCH, { title: "Rain", html: "<p>rain</p>" })) as {
      sketch: string;
    };
    const edited = await d.run(EDIT, {
      app: shown.sketch,
      version: "0.1.0",
      edits: [{ find: "rain", replace: "more rain" }],
    });
    expect(edited).toMatchObject({ app: shown.sketch, version: "0.1.1" });
    expect(d.saves().at(-1)?.temporary).toBe(true);
    expect(d.store[MADE_KEY]).toBeUndefined();
  });
});

describe("the commands of an app she makes (#1999)", () => {
  const add = { name: "add-task", title: "Add a task", description: "Adds a task." };
  const declared = (d: ReturnType<typeof desk>) =>
    (
      d.saves().at(-1)?.manifest as { contributes?: { commands?: Array<{ id: string }> } }
    )?.contributes?.commands?.map((c) => c.id);

  it("make declares them in a request the spec accepts, and a change keeps them unless it names some", async () => {
    const d = desk();
    await d.run(MAKE, { name: "Todo", id: "todo", html: "<ul></ul>", commands: [add] });
    expect(schemas().validate(d.saves().at(-1), SAVE)).toEqual([]);
    expect(declared(d)).toEqual(["local.todo.add-task"]);
    await d.run(MAKE, { name: "Todo", app: "local.todo", html: "<ol></ol>" });
    expect(declared(d)).toEqual(["local.todo.add-task"]);
    const clear = { name: "clear", title: "Clear" };
    await d.run(MAKE, { name: "Todo", app: "local.todo", html: "<ol></ol>", commands: [clear] });
    expect(declared(d)).toEqual(["local.todo.clear"]);
    await d.run(MAKE, { name: "Todo", app: "local.todo", html: "<ol></ol>", commands: [] });
    expect(declared(d)).toBeUndefined();
    // A new app under a taken id declares its own id's commands, never the other app's.
    await d.run(MAKE, { name: "Todo", id: "todo", html: "<ul></ul>", commands: [add] });
    expect(declared(d)).toEqual(["local.todo-2.add-task"]);
  });

  it("a bad command saves nothing and says what to change", async () => {
    const d = desk();
    const bad = { name: "Todo", html: "<p>", commands: [{ name: "Add Task", title: "Add" }] };
    await expect(d.run(MAKE, bad)).rejects.toThrow(/Command 1: name is lowercase/);
    expect(d.saves()).toEqual([]);
  });

  it("an edit keeps them, changes them alone or with its edits, and Undo brings the ones before back", async () => {
    const d = desk();
    await d.run(MAKE, { name: "Todo", id: "todo", html: "<p>one</p>", commands: [add] });
    await d.run(EDIT, {
      app: "local.todo",
      version: "0.1.0",
      edits: [{ find: "<p>one</p>", replace: "<p>two</p>" }],
    });
    expect(declared(d)).toEqual(["local.todo.add-task"]);
    const alone = await d.run(EDIT, {
      app: "local.todo",
      version: "0.1.1",
      commands: [add, { name: "clear", title: "Clear" }],
    });
    expect(alone).toMatchObject({ version: "0.1.2", previous: "0.1.1" });
    expect(declared(d)).toEqual(["local.todo.add-task", "local.todo.clear"]);
    // The files stay as they were.
    expect(((d.saves().at(-1)?.files as File[]) ?? [])[0]?.text).toContain("<p>two</p>");
    await d.run(EDIT, {
      app: "local.todo",
      version: "0.1.2",
      edits: [{ find: "<p>two</p>", replace: "<p>three</p>" }],
      commands: [],
    });
    expect(declared(d)).toBeUndefined();
    const actions = d.notices.at(-1)?.actions as Array<{ args: unknown }>;
    await d.run(REMOVE, actions[0]?.args);
    expect(declared(d)).toEqual(["local.todo.add-task", "local.todo.clear"]);
  });

  it("an edit with restore takes no commands, and a bad one saves nothing", async () => {
    const d = desk();
    await d.run(MAKE, { name: "Todo", id: "todo", html: "<p>one</p>" });
    const saved = d.saves().length;
    await expect(
      d.run(EDIT, { app: "local.todo", restore: "0.1.0", commands: [add] }),
    ).rejects.toThrow(/either edits or commands/);
    await expect(
      d.run(EDIT, { app: "local.todo", version: "0.1.0", commands: [{ name: "x" }] }),
    ).rejects.toThrow(/Command 1: title/);
    await expect(d.run(EDIT, { app: "local.todo", version: "0.1.0" })).rejects.toThrow(/edits/);
    expect(d.saves()).toHaveLength(saved);
  });

  it("make and edit give what an app reaches (#2016), kept by a change that leaves it out", async () => {
    const d = desk();
    const reach = { hosts: ["api.open-meteo.com"] };
    const forecast = { name: "forecast", title: "Forecast", readOnly: true };
    await d.run(MAKE, { name: "Weather", html: "<p>", permissions: reach, commands: [forecast] });
    const reached = () =>
      (d.saves().at(-1)?.manifest as { permissions?: unknown } | undefined)?.permissions;
    expect(schemas().validate(d.saves().at(-1), SAVE)).toEqual([]);
    expect(reached()).toEqual([{ permission: "net:fetch", hosts: ["api.open-meteo.com"] }]);
    // Its page throws the desk's words when a reach is refused.
    const page = (d.saves().at(-1) as { files: Array<{ text: string }> }).files[0]?.text ?? "";
    expect(page).toContain("window.deskRefusals = ");
    expect(page).toContain("Settings › Apps can show its review again.");
    await d.run(MAKE, { name: "Weather", app: "local.weather", html: "<ol></ol>" });
    expect(reached()).toEqual([{ permission: "net:fetch", hosts: ["api.open-meteo.com"] }]);
    const calendar = { permissions: { calendar: "read" }, commands: [] };
    await d.run(EDIT, { app: "local.weather", version: "0.1.1", ...calendar });
    expect(reached()).toEqual([
      { permission: "data:read", kinds: ["event"], sources: ["desk.calendar"] },
    ]);
    // Marks that do not match what it reaches save nothing.
    const saved = d.saves().length;
    const unmarked = { app: "local.weather", version: "0.1.2", permissions: reach };
    await expect(
      d.run(EDIT, { ...unmarked, commands: [{ name: "post", title: "Post" }] }),
    ).rejects.toThrow(/Command post: .*readOnly/);
    expect(d.saves()).toHaveLength(saved);
  });
});

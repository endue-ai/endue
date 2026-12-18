// @vitest-environment jsdom
// Eris makes apps and sketches with the desk's own tools (ADR 0806): app.save with a valid request,
// the window opened, the ids she made kept, only hers changed or removed, Undo of a new app and of
// a change, and a temporary sketch kept for good without its files given again.
import { describe, expect, it } from "vitest";
import app from "../../../../specs/app/v0/app.schema.json";
import contributes from "../../../../specs/app/v0/contributes.schema.json";
import permission from "../../../../specs/app/v0/permission.schema.json";
import apps from "../../../../specs/bridge/v0/apps.schema.json";
import bridge from "../../../../specs/bridge/v0/bridge.schema.json";
import { type SchemaDocument, Schemas } from "../propose/schema";
import type { ShellCtx } from "../shell/context";
import { emptyState, Store } from "../shell/state";
import { KEEP, MADE_KEY, MAKE, mountErisMake, REMOVE, SKETCH } from "./commands";

type Run = (args?: unknown, from?: unknown) => unknown;
type App = { id: string; temporary?: boolean; manifest?: Record<string, unknown> };

function desk(held: App[] = []) {
  const commands = new Map<string, Run>();
  const ran: Array<[string, unknown]> = [];
  const calls: Array<[string, Record<string, unknown>]> = [];
  const notices: Array<Record<string, unknown>> = [];
  const store: Record<string, unknown> = {};
  const installed = new Map(held.map((a) => [a.id, a]));
  const ctx = {
    store: new Store(emptyState("en")),
    wall: () => Date.parse("2026-12-18T10:00:00Z"),
    runtime: {
      commands: {
        define: (id: string, spec: { run: Run }) => {
          commands.set(id, spec.run);
          return () => commands.delete(id);
        },
        run: (id: string, args?: unknown) => {
          ran.push([id, args]);
          return Promise.resolve();
        },
      },
      notify: (notice: Record<string, unknown>) => notices.push(notice),
    },
  } as unknown as ShellCtx;
  const core = {
    call: (method: string, params: Record<string, unknown>) => {
      calls.push([method, params]);
      if (method === "app.list") return Promise.resolve({ apps: [...installed.values()] });
      if (method === "store.get") return Promise.resolve({ value: store[String(params.key)] });
      if (method === "store.set") {
        store[String(params.key)] = params.value;
        return Promise.resolve({});
      }
      if (method === "app.save") {
        const manifest = params.manifest as { id: string };
        const app = {
          id: manifest.id,
          manifest,
          temporary: params.temporary === true || undefined,
        };
        installed.set(manifest.id, app);
        return Promise.resolve({ app: { ...app, folder: `/data/apps/${manifest.id}` } });
      }
      if (method === "app.remove") {
        installed.delete(String(params.app));
        return Promise.resolve({});
      }
      return Promise.reject(new Error(`unexpected ${method}`));
    },
  };
  mountErisMake(ctx, core as never);
  const run = (id: string, args?: unknown) =>
    Promise.resolve(commands.get(id)?.(args, { caller: "agent:eris" }));
  const saves = () =>
    calls.filter(([m]) => m === "app.save").map(([, p]) => p) as Array<Record<string, unknown>>;
  return { run, ran, calls, notices, store, installed, saves };
}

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

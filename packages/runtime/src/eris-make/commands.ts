/**
 * Eris makes apps and sketches with the desk's own tools (ADR 0807), whatever brain answers:
 * `desk.eris.app.make` saves a UI app inside `local.` through app.save, from a template or a page
 * she writes, and opens it; `desk.eris.app.remove` takes one she made away (and is make's Undo,
 * which brings an earlier version back when this session changed one); `desk.eris.sketch` shows a
 * free page in a window as a temporary app kept for a week; `desk.eris.sketch.keep` keeps one for
 * good. The ids she made are kept in the runtime's store (`eris.apps`), and only those, and her
 * sketches, are hers to change or remove. They fall under `desk.eris.*` (ADR 0296).
 */
import type { AppInfo, AppManifest, AppSaveFile, BridgeClient } from "@endue-ai/bridge";
import type { ShellCtx } from "../shell/context";
import { makeText } from "./copy";
import { appOf, freeOf, idFor, type MakeArgs, readMake, sketchIdFor } from "./model";
import {
  KEEP,
  KEEP_TOOL,
  MAKE,
  MAKE_TOOL,
  REMOVE,
  REMOVE_TOOL,
  SKETCH,
  SKETCH_TOOL,
} from "./specs";

export { KEEP, MAKE, REMOVE, SKETCH } from "./specs";

const MANAGE = { permission: "app:manage" } as const;
/** The runtime's store key that lists the apps she made. */
export const MADE_KEY = "eris.apps";
const APP = { width: 480, height: 560, icon: "sparkle" };
const SKETCHED = { width: 720, height: 520, icon: "sparkle" };
/** How many times opening a just-saved app is tried, and how long apart, while the desk mounts it. */
const TRIES = 4;
const APART_MS = 250;

type Core = Pick<BridgeClient, "call">;
type Saved = { manifest: AppManifest; files: AppSaveFile[] };

export function mountErisMake(ctx: ShellCtx, core: Core): () => void {
  const commands = ctx.runtime?.commands;
  if (!commands) return () => {};
  const lang = () => ctx.store.get().lang;
  /** What this session saved last for each app, and the version before it, for Undo. */
  const saved = new Map<string, Saved>();
  const before = new Map<string, Saved>();
  let mine: Set<string> | undefined;
  let lastSketch: { id: string; at: number } | undefined;

  const apps = async (): Promise<Map<string, AppInfo>> => {
    const { apps } = await core.call("app.list", { scope: MANAGE });
    return new Map(apps.map((app) => [app.id, app]));
  };
  const made = async (): Promise<Set<string>> => {
    if (mine) return mine;
    const { value } = await core.call("store.get", { key: MADE_KEY }).catch(() => ({ value: [] }));
    mine = new Set(Array.isArray(value) ? value.filter((id) => typeof id === "string") : []);
    return mine;
  };
  const remember = async (id: string, keep: boolean) => {
    const ids = await made();
    if (keep) ids.add(id);
    else ids.delete(id);
    await core.call("store.set", { key: MADE_KEY, value: [...ids] });
  };
  const hers = async (id: string, held: Map<string, AppInfo>) =>
    held.has(id) && ((await made()).has(id) || held.get(id)?.temporary === true);

  /** Open the app's window; the desk mounts a new app on app.changed, which may not be in yet. */
  const open = async (id: string): Promise<boolean> => {
    for (let n = 0; n < TRIES; n += 1) {
      try {
        await commands.run("desk.apps.open", { app: id });
        return true;
      } catch {
        await new Promise((resolve) => setTimeout(resolve, APART_MS));
      }
    }
    return false;
  };

  const save = async (id: string, app: Saved, temporary: boolean) => {
    const { app: info } = await core.call("app.save", {
      ...app,
      ...(temporary ? { temporary: true } : {}),
      scope: MANAGE,
    });
    const earlier = saved.get(id);
    if (earlier) before.set(id, earlier);
    else before.delete(id);
    saved.set(id, app);
    return info;
  };

  const tell = (title: string, action?: { command: string; args: unknown }) =>
    ctx.runtime?.notify({
      caller: "desk",
      title,
      level: "success",
      ...(action ? { actions: [{ label: makeText(lang(), "undo"), ...action }] } : {}),
    });

  /** The id she saves under: the app she names, which must be hers, or a free one. */
  const target = async (given: MakeArgs, sketch: boolean): Promise<[string, boolean]> => {
    const held = await apps();
    if (given.app) {
      if (!(await hers(given.app, held)))
        throw new Error(`${given.app} is not an app Eris made; make a new one instead.`);
      return [given.app, true];
    }
    const id = sketch ? sketchIdFor(given, ctx.wall()) : idFor(given);
    return [freeOf(id, new Set(held.keys())), false];
  };

  const make = async (args: unknown) => {
    const given = readMake(args);
    const [id, changed] = await target(given, false);
    const info = await save(id, appOf(given, id, lang(), APP), false);
    await remember(id, true);
    const opened = await open(id);
    const key = changed ? "changed" : "made";
    tell(makeText(lang(), key, { name: given.name }), {
      command: REMOVE,
      args: { app: id, undo: true, changed },
    });
    return { app: id, name: given.name, changed, opened, folder: info.folder };
  };

  /** Her removal, and make's Undo: a changed app goes back to the version before. */
  const remove = async (args: unknown) => {
    const given = (args ?? {}) as {
      app?: unknown;
      undo?: unknown;
      changed?: unknown;
      result?: { app?: unknown; changed?: unknown };
    };
    const id = typeof given.app === "string" ? given.app : given.result?.app;
    if (typeof id !== "string") throw new Error("Name the app to remove: app.");
    if (!(await hers(id, await apps())))
      throw new Error(`${id} is not an app Eris made; only those can be removed here.`);
    const undo = given.undo === true || given.result !== undefined;
    if (undo && (given.changed === true || given.result?.changed === true)) {
      // Undo of a change brings the version before back, and never removes the app.
      const earlier = before.get(id);
      if (!earlier) throw new Error(`The version of ${id} before the change is not kept.`);
      await save(id, earlier, false);
      before.delete(id);
      return { app: id, restored: true };
    }
    await core.call("app.remove", { app: id, scope: MANAGE });
    saved.delete(id);
    before.delete(id);
    await remember(id, false);
    if (lastSketch?.id === id) lastSketch = undefined;
    tell(makeText(lang(), "removed", { app: id }));
    return { app: id, removed: true };
  };

  const sketch = async (args: unknown) => {
    const given = readMake(args, "title");
    const [id, changed] = await target(given, true);
    await save(id, appOf(given, id, lang(), SKETCHED), true);
    lastSketch = { id, at: ctx.wall() };
    const opened = await open(id);
    return { sketch: id, changed, opened, temporary: true, keptForDays: 7 };
  };

  const keep = async (args: unknown) => {
    const given = (args ?? {}) as { sketch?: unknown; name?: unknown };
    const id = typeof given.sketch === "string" ? given.sketch : lastSketch?.id;
    if (!id) throw new Error("There is no sketch to keep: show one with desk.eris.sketch first.");
    const info = (await apps()).get(id);
    if (!info?.manifest || info.temporary !== true)
      throw new Error(`${id} is not a sketch waiting to be kept.`);
    const name =
      typeof given.name === "string" && given.name.trim()
        ? given.name.trim().slice(0, 60)
        : (info.manifest.name ?? id);
    const surfaces = info.manifest.surfaces?.map((s) => ({ ...s, title: name }));
    const manifest: AppManifest = { ...info.manifest, name, ...(surfaces ? { surfaces } : {}) };
    await core.call("app.save", { manifest, scope: MANAGE });
    const files = saved.get(id)?.files;
    if (files) saved.set(id, { manifest, files });
    await remember(id, true);
    tell(makeText(lang(), "kept", { name }));
    return { app: id, name, kept: true };
  };

  const title = (key: Parameters<typeof makeText>[1]) => () => makeText(lang(), key);
  const offs = [
    commands.define(MAKE, {
      title: title("cmdMake"),
      owner: "desk",
      keywords: ["eris", "app", "make", "build", "create", "tool"],
      run: make,
      agent: MAKE_TOOL,
      undo: REMOVE,
    }),
    commands.define(REMOVE, {
      title: title("cmdRemove"),
      owner: "desk",
      keywords: ["eris", "app", "remove", "delete", "undo"],
      run: remove,
      agent: REMOVE_TOOL,
    }),
    commands.define(SKETCH, {
      title: title("cmdSketch"),
      owner: "desk",
      keywords: ["eris", "sketch", "visual", "diagram", "show", "draw"],
      run: sketch,
      agent: SKETCH_TOOL,
    }),
    commands.define(KEEP, {
      title: title("cmdKeep"),
      owner: "desk",
      keywords: ["eris", "sketch", "keep", "save", "app"],
      run: keep,
      agent: KEEP_TOOL,
    }),
  ];
  return () => {
    for (const off of offs) off();
  };
}

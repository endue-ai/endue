/**
 * Eris makes apps and sketches with the desk's own tools (ADR 0807), whatever brain answers:
 * `desk.eris.app.make` saves a UI app inside `local.` through app.save, from a template or a page
 * she writes, and opens it; `desk.eris.app.remove` takes one she made away (and is make's Undo,
 * which brings an earlier version back when this session changed one); `desk.eris.sketch` shows a
 * free page in a window as a temporary app kept for a week; `desk.eris.sketch.keep` keeps one for
 * good. The ids she made are kept in the runtime's store (`eris.apps`), and only those, and her
 * sketches, are hers to change or remove. `desk.eris.app.read` reads one's files at a version the
 * core keeps (app.source) and `desk.eris.app.edit` changes part of the version she read or brings an
 * earlier one back as the newest (#1935); every save of one is a new version, which the core
 * numbers, so Undo of a change brings the version it names back, after a restart too. An app or
 * sketch may declare commands its page answers (#1999, ADR 0947): make and sketch keep those of the
 * app they change when they name none, edit changes them alone or with its edits. They fall under
 * `desk.eris.*` (ADR 0296).
 */
import type {
  AppInfo,
  AppManifest,
  AppSaveFile,
  AppSourceResult,
  BridgeClient,
} from "@endue-ai/bridge";
import type { ShellCtx } from "../shell/context";
import { mountErisBuild } from "./build";
import { pageChecks } from "./check";
import { makeText, pageRefusals } from "./copy";
import { applyEdits, readEdits } from "./edit";
import { mountAppExport } from "./export";
import { contributionsOf, readCommands, withCommands } from "./made-commands";
import { readPermissions, withPermissions } from "./made-permissions";
import { appOf, freeOf, idFor, type MakeArgs, readMake, sketchIdFor } from "./model";
import { openApp } from "./open";
import {
  EDIT,
  EDIT_TOOL,
  KEEP,
  KEEP_TOOL,
  MAKE,
  MAKE_TOOL,
  READ,
  READ_TOOL,
  REMOVE,
  REMOVE_TOOL,
  SKETCH,
  SKETCH_TOOL,
} from "./specs";
import { marketOf, mountAppSubmit, SUBMIT_SETTING } from "./submit";
import { frameTheme } from "./trial";

export { BUILD, EDIT, KEEP, MAKE, READ, REMOVE, SKETCH } from "./specs";

const MANAGE = { permission: "app:manage" } as const;
/** The runtime's store key that lists the apps she made. */
export const MADE_KEY = "eris.apps";
const APP = { width: 480, height: 560, icon: "sparkle" };
const SKETCHED = { width: 720, height: 520, icon: "sparkle" };

type Core = Pick<BridgeClient, "call">;
type Saved = { manifest: AppManifest; files: AppSaveFile[] };

/**
 * `checkMs`: how long her tools wait for a page's report (`check.ts`); `buildPollMs`: how often a
 * build no run end was heard of is looked at again (`build.ts`).
 */
export function mountErisMake(
  ctx: ShellCtx,
  core: Core,
  options: { checkMs?: number; buildPollMs?: number } = {},
): () => void {
  const commands = ctx.runtime?.commands;
  if (!commands) return () => {};
  const checks = pageChecks(ctx.runtime?.apps, () => ctx.wall(), options.checkMs);
  const lang = () => ctx.store.get().lang;
  const theme = () => frameTheme(ctx.runtime?.theme?.());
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

  const open = (id: string): Promise<boolean> => openApp(commands, id);

  const save = async (app: Saved, temporary: boolean) => {
    const { app: info } = await core.call("app.save", {
      ...app,
      ...(temporary ? { temporary: true } : {}),
      scope: MANAGE,
    });
    return info;
  };

  /** Her app's files at `version`, or at its current one. */
  const source = (id: string, version?: string): Promise<AppSourceResult> =>
    core.call("app.source", { app: id, ...(version ? { version } : {}), scope: MANAGE });

  /** The id `args` names in `key`, which must be an app she made. */
  const named = async (args: unknown, key: string, verb: string) => {
    const given = (args ?? {}) as Record<string, unknown>;
    const id = given[key];
    if (typeof id !== "string" || !id) throw new Error(`Name the app to ${verb}: ${key}.`);
    const held = await apps();
    if (!(await hers(id, held)))
      throw new Error(`${id} is not an app Eris made; only those can be changed here.`);
    return { id, given, info: held.get(id) };
  };

  /** Bring version `from` of her app back as its newest version. */
  const restore = async (id: string, from: string, info: AppInfo | undefined) => {
    const earlier = await source(id, from);
    const saved = await save(
      { manifest: earlier.manifest, files: earlier.files },
      info?.temporary === true,
    );
    const previous = info?.manifest?.version;
    const version = saved.manifest?.version;
    return {
      app: id,
      name: earlier.manifest.name ?? id,
      version,
      restored: earlier.version,
      previous,
    };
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
    const held = changed ? (await apps()).get(id)?.manifest : undefined;
    const previous = held?.version;
    const kept = held?.contributes?.commands;
    const words = pageRefusals(lang());
    const info = await save(appOf(given, id, lang(), APP, kept, held?.permissions, words), false);
    await remember(id, true);
    const heard = checks.expect(id);
    const opened = await open(id);
    const key = changed ? "changed" : "made";
    tell(makeText(lang(), key, { name: given.name }), {
      command: REMOVE,
      args: { app: id, undo: true, changed, ...(previous ? { version: previous } : {}) },
    });
    const version = info.manifest?.version;
    const check = await heard(opened);
    return {
      app: id,
      name: given.name,
      changed,
      opened,
      folder: info.folder,
      version,
      previous,
      check,
    };
  };

  const read = async (args: unknown) => {
    const { id, given } = await named(args, "app", "read");
    const version = typeof given.version === "string" ? given.version : undefined;
    const found = await source(id, version);
    const { manifest, files, versions } = found;
    return { app: id, name: manifest.name, version: found.version, versions, files };
  };

  /** Part of the version she read changed, or an earlier version brought back: a new version. */
  const edit = async (args: unknown) => {
    const { id, given, info } = await named(args, "app", "change");
    const temporary = info?.temporary === true;
    if (given.restore !== undefined) {
      if ([given.edits, given.commands, given.permissions].some((part) => part !== undefined))
        throw new Error(
          "Give either edits or commands or permissions, to change part of the app, or restore, to bring an earlier version back.",
        );
      if (typeof given.restore !== "string")
        throw new Error("restore is an earlier version, from what desk.eris.app.read lists.");
      const back = await restore(id, given.restore, info);
      const heard = checks.expect(id);
      const opened = await open(id);
      tell(
        makeText(lang(), "restored", { name: back.name, version: back.restored }),
        undo(id, back.previous),
      );
      return { ...back, changed: true, opened, check: await heard(opened) };
    }
    if (typeof given.version !== "string")
      throw new Error(`Give version: the version you read with ${READ}, which the edits change.`);
    const commands = readCommands(given.commands);
    const permissions = readPermissions(given.permissions);
    // Commands or permissions alone change what the app declares and leave its files as they are.
    const declares = commands !== undefined || permissions !== undefined;
    const edits = declares && given.edits === undefined ? [] : readEdits(given.edits);
    const now = await source(id);
    if (now.version !== given.version)
      throw new Error(
        `${id} is at ${now.version} now, not ${given.version}: read it again with ${READ} and change that version.`,
      );
    const files = edits.length ? applyEdits(now.files, edits) : now.files;
    const manifest = withPermissions(
      commands ? withCommands(now.manifest, contributionsOf(id, commands)) : now.manifest,
      permissions,
    );
    const saved = await save({ manifest, files }, temporary);
    const heard = checks.expect(id);
    const opened = await open(id);
    tell(makeText(lang(), "changed", { name: now.manifest.name ?? id }), undo(id, now.version));
    const version = saved.manifest?.version;
    return {
      app: id,
      version,
      previous: now.version,
      changed: true,
      opened,
      check: await heard(opened),
    };
  };

  /** The Undo of a change: the version before it, brought back. */
  const undo = (id: string, version: string | undefined) =>
    version
      ? { command: REMOVE, args: { app: id, undo: true, changed: true, version } }
      : undefined;

  /** Her removal, and make's Undo: a changed app goes back to the version before. */
  const remove = async (args: unknown) => {
    const given = (args ?? {}) as {
      app?: unknown;
      undo?: unknown;
      changed?: unknown;
      version?: unknown;
      result?: { app?: unknown; changed?: unknown; previous?: unknown };
    };
    const id = typeof given.app === "string" ? given.app : given.result?.app;
    if (typeof id !== "string") throw new Error("Name the app to remove: app.");
    const held = await apps();
    if (!(await hers(id, held)))
      throw new Error(`${id} is not an app Eris made; only those can be removed here.`);
    const undoing = given.undo === true || given.result !== undefined;
    if (undoing && (given.changed === true || given.result?.changed === true)) {
      // Undo of a change brings the version before back as the newest, and never removes the app.
      const version = given.version ?? given.result?.previous;
      if (typeof version !== "string")
        throw new Error(`Name the version of ${id} to bring back: version.`);
      const { name: _, ...back } = await restore(id, version, held.get(id));
      return back;
    }
    await core.call("app.remove", { app: id, scope: MANAGE });
    await remember(id, false);
    if (lastSketch?.id === id) lastSketch = undefined;
    tell(makeText(lang(), "removed", { app: id }));
    return { app: id, removed: true };
  };

  const sketch = async (args: unknown) => {
    const given = readMake(args, "title");
    const [id, changed] = await target(given, true);
    const kept = changed ? (await apps()).get(id)?.manifest?.contributes?.commands : undefined;
    await save(appOf(given, id, lang(), SKETCHED, kept, [], pageRefusals(lang())), true);
    const heard = checks.expect(id);
    lastSketch = { id, at: ctx.wall() };
    const opened = await open(id);
    const check = await heard(opened);
    return { sketch: id, changed, opened, temporary: true, keptForDays: 7, check };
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
    commands.define(READ, {
      title: title("cmdRead"),
      owner: "desk",
      keywords: ["eris", "app", "read", "source", "version"],
      run: read,
      agent: READ_TOOL,
    }),
    commands.define(EDIT, {
      title: title("cmdEdit"),
      owner: "desk",
      keywords: ["eris", "app", "edit", "change", "version", "restore"],
      run: edit,
      agent: EDIT_TOOL,
      undo: REMOVE,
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
    // A larger app built by a coding agent, saved as hers through the same tools (ADR 0952).
    mountErisBuild(
      ctx,
      {
        core,
        lang,
        apps,
        hers,
        source,
        save,
        remember,
        open,
        expect: checks.expect,
        theme,
      },
      { pollMs: options.buildPollMs },
    ),
    // The person's export of an app made here, for a market's review (ADR 0961).
    mountAppExport(commands, { core, lang, theme }),
    // And its submission to a market on this computer (ADR 0967).
    mountAppSubmit(commands, {
      core,
      lang,
      theme,
      market: () => marketOf(ctx.runtime?.settings.get<unknown>(SUBMIT_SETTING)),
    }),
  ];
  return () => {
    for (const off of offs) off();
  };
}

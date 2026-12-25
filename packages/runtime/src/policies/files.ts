/**
 * desk.files (files.el, auto-mode-alist): which app opens a file, the recent files, saving, and
 * what happens when a file changes on disk. The desk never reads or writes files itself: the app
 * that opens a file does, under its own permissions, and the desk asks it to (desk.files.visit,
 * desk.files.save, desk.files.revert). Opening a file the person chose never asks: the desk gives its
 * opener read access to the file's folder first (perm.grant, ADR 0131). An autoload opener that is
 * off comes on for a file and, when the desk turned it on, goes off again with its last buffer (ADR
 * 0046). A file no rule names opens in the fallbacks (`files-open.ts`), and a file is named in one
 * spelling, so it is one buffer. Openers can give each file its own window (ADR 0212).
 */

import { failureNotice } from "@endue-ai/ui";
import { WORKSPACE_TOOLS } from "../agent-specs";
import { type Buffer, baseName, windowOf } from "../buffers";
import { type AgentSpec, CommandError, type CommandHandler } from "../commands";
import type { NoticeInput } from "../notify";
import { autoloads } from "../policy";
import type { BufferEvents, BuffersPolicy } from "./buffers";
import { type DeskContext, disposer, type Installed } from "./context";
import { fileChanges } from "./files-changed";
import { installFileChoices, pickFileChoice } from "./files-choices";
import {
  type FileFilter,
  filterFor,
  OPEN_FOR_AGENTS,
  onePath,
  opener,
  openers,
  personChose,
} from "./files-open";
import { defineRecentHere } from "./files-recent";
import { fileWindows } from "./files-windows";
import { type PolicyKey, policyWords } from "./words";

export { folderRead, opener, personChose } from "./files-open";

export interface RecentFile {
  path: string;
  app: string;
}

export interface FilesPolicy extends Installed {
  /** The app that opens `path` as the rules say (case folded when none matches as written). */
  openerFor(path: string): string | undefined;
  recent(): RecentFile[];
  /** Read the recent files the desk kept (store.get); call once at start. */
  load(): Promise<void>;
  /** Once the session is back: turn off the autoload apps the desk turned on that hold no file. */
  settle(): void;
}

const RECENT_KEY = "files.recent";
/** The autoload apps the desk turned on for a file, kept so that a restart still knows them. */
const AUTOLOADED_KEY = "files.autoloaded";
const MANAGE = { permission: "app:manage" } as const;

export function installFiles(
  ctx: DeskContext,
  buffers: BuffersPolicy & BufferEvents,
  notify: (input: NoticeInput) => void,
  pickFile?: (filter?: FileFilter) => Promise<string | null>,
  /** The recent list in the store could not be read; it was kept as `<key>.broken` (ADR 0061). */
  broken?: (key: string) => void,
  /**
   * The host's name for a path: the folders above the file followed through their links, the home
   * folder as `~`; it answers the path as given when it cannot say. Without it, one spelling only.
   */
  realPath?: (path: string) => Promise<string>,
): FilesPolicy {
  const { hub, bridge } = ctx;
  const { commands, settings } = hub;
  const say = policyWords(ctx);
  const list = buffers.buffers;
  const offs = disposer();
  const choices = installFileChoices(ctx, list);
  offs.add(choices.dispose);
  let recent: RecentFile[] = [];
  offs.add(
    defineRecentHere(
      commands,
      () => recent,
      () => ctx.language?.() ?? "en",
    ),
  );
  /** When the desk last had each path saved, so the app's own write is not reported as a change. */
  const savedAt = new Map<string, number>();
  /** Autoload apps that were off until the desk turned them on for a file; not the person's. */
  const autoloaded = new Set<string>();
  const keepAutoloaded = () =>
    void bridge.call("store.set", { key: AUTOLOADED_KEY, value: [...autoloaded] }).catch(() => {});
  /** Apps the desk just turned off, until the app list says so too. */
  const goingOff = new Set<string>();
  offs.add(
    hub.onPolicy(() => {
      for (const app of goingOff) if (!hub.enabled(app)) goingOff.delete(app);
    }),
  );

  const remember = (file: RecentFile) => {
    const max = settings.get("desk.files.recent-max", 20);
    recent = [file, ...recent.filter((r) => r.path !== file.path)].slice(0, Math.max(0, max));
    void bridge.call("store.set", { key: RECENT_KEY, value: recent }).catch(() => {});
  };

  /** Turn the opener on when it is off, and wait until it can answer. */
  const ready = async (app: string) => {
    if (!ctx.mounted(app)) {
      const info = hub.apps.find((p) => p.id === app);
      const off = goingOff.delete(app) || info?.enabled === false;
      await ctx.launch(app, info?.autoStart === true);
      // Off and autoload: the desk turned it on, so the desk turns it off after its last file.
      if (autoloads(info) && off && !autoloaded.has(app)) {
        autoloaded.add(app);
        keepAutoloaded();
      }
    } else await ctx.launch(app);
    await ctx.whenReady(app);
  };

  /** Turn off an autoload app the desk turned on, once it holds no buffer: its windows go now. */
  const release = (app: string) => {
    if (!autoloaded.has(app) || list.ofApp(app).some((b) => !b.surface)) return;
    autoloaded.delete(app);
    keepAutoloaded();
    if (ctx.mounted(app))
      for (const key of (ctx.instances?.(app) ?? [app]).reverse()) ctx.unmount(key);
    goingOff.add(app);
    const automatic = hub.apps.find((p) => p.id === app)?.autoStart;
    void bridge
      .call("app.setEnabled", {
        app,
        enabled: false,
        ...(automatic ? { automatic } : {}),
        scope: MANAGE,
      })
      .catch(() => {});
  };
  /** Files whose buffer has not shown yet (opened with `show: false`), by path. */
  const unshown = new Set<string>();
  const windows = fileWindows(ctx, list);
  offs.add(
    buffers.onClosed((buffer) => {
      if (buffer.path) unshown.delete(buffer.path);
      choices.close(buffer.id);
      windows.closed(buffer);
      release(buffer.app);
    }),
  );

  /** Opens still waiting for their app's visit (a permission prompt, a long read), by path. */
  const visiting = new Map<string, { opening: Promise<string>; show: boolean }>();

  /** Show an open file's buffer; the first time, the file joins the recent files. */
  const reveal = async (id: string) => {
    const buffer = list.get(id);
    if (buffer?.path && unshown.delete(buffer.path))
      remember({ path: buffer.path, app: buffer.app });
    await buffers.show(id);
    return id;
  };

  /**
   * `path` as its buffer is named: one spelling, and the host's name for it (links followed, the
   * home folder as `~`) unless a buffer or a visit already has that spelling.
   */
  const named = async (path: string) => {
    const one = onePath(path);
    if (!realPath || list.byPath(one) || visiting.has(one)) return one;
    return onePath(await realPath(one).catch(() => one));
  };

  /**
   * Open `path`, or show its buffer; with `show` false (find-file-noselect), open it without showing
   * it. A second open while the first visit is still on its way joins that one: the app cannot
   * show a buffer it does not hold yet ("No note file:…").
   */
  const open = async (
    given: string,
    by?: string,
    show = true,
    chosen = true,
    caller?: string,
    window?: string,
  ): Promise<string> => {
    const path = await named(given);
    const going = visiting.get(path);
    const existing = list.byPath(path);
    if (going || existing) {
      const id = going ? await going.opening : existing?.id;
      const buffer = id && list.get(id);
      if (!buffer) throw new CommandError("failed", "the file was closed");
      if (chosen) await choices.read(buffer.app, path, buffer.id);
      return show && !going?.show ? reveal(buffer.id) : buffer.id;
    }
    const opening = visit(path, by, show, chosen, caller, window).finally(() => {
      if (visiting.get(path)?.opening === opening) visiting.delete(path);
    });
    visiting.set(path, { opening, show });
    return opening;
  };

  /** The apps that may open `path`, in turn: the one named, its rule's, or the fallbacks. */
  const openersOf = (path: string, by: string | undefined) => {
    if (by) return [by];
    const fallback = settings.get("desk.files.fallback", "endue.data");
    const installed = (app: string) => hub.apps.some((p) => p.id === app);
    return openers(hub.policy.files, path, typeof fallback === "string" ? fallback : "", installed);
  };

  const visit = async (
    path: string,
    by: string | undefined,
    show: boolean,
    chosen: boolean,
    caller: string | undefined,
    window: string | undefined,
  ) => {
    const apps = openersOf(path, by);
    if (apps.length === 0) {
      const title = say("filesNoApp", { name: baseName(path) });
      notify({ caller: "desk", title, level: "warning" });
      throw new CommandError("failed", `no app opens ${path}`);
    }
    const id = `file:${path}`;
    for (const [at, app] of apps.entries()) {
      const { key, opened } = await windows.place(app, caller, () => ready(app), window);
      if (chosen) await choices.read(app, path, id);
      const file = { id, name: baseName(path), app, path, modified: false, surface: false };
      list.add(key === app ? file : { ...file, instance: key });
      windows.placed(key, opened);
      try {
        await ctx.request(key, "desk.files.visit", { buffer: id, path });
      } catch (error) {
        choices.close(id);
        list.remove(id);
        windows.placed(key, opened);
        release(app);
        // The text opener could not read a name without an extension: the fallback shows it.
        if (at < apps.length - 1) continue;
        notify({
          caller: "desk",
          title: say("filesNotOpened", { name: baseName(path) }),
          body: failureNotice(error, ctx.language?.()),
          level: "error",
        });
        throw error;
      }
      break;
    }
    unshown.add(path);
    return show ? reveal(id) : id;
  };

  const fileBuffer = (args: unknown) => {
    const named = (args as { buffer?: string } | undefined)?.buffer;
    const buffer = named ? list.get(named) : list.current();
    if (!buffer?.path) throw new CommandError("failed", "the buffer in use holds no file");
    return buffer as typeof buffer & { path: string };
  };

  /** Have a file's app read it again. */
  const read = (buffer: Buffer) =>
    ctx.request(windowOf(buffer), "desk.files.revert", { buffer: buffer.id, path: buffer.path });

  const revert = async (args: unknown) => {
    const buffer = fileBuffer(args);
    await read(buffer);
    list.update(buffer.id, { modified: false });
    return buffer.id;
  };

  const define = (
    id: string,
    title: PolicyKey,
    run: CommandHandler,
    keywords: string[],
    agent?: AgentSpec,
  ) =>
    offs.add(
      commands.define(id, {
        title: () => say(title),
        keywords: ["files", ...keywords],
        owner: "desk.files",
        run,
        ...(agent ? { agent } : {}),
      }),
    );

  define(
    "desk.files.open",
    "filesOpen",
    async (args, from) => {
      const { path, app, show, grant, window } = (args ?? {}) as {
        path?: string;
        app?: string;
        /** The window it was in: a session puts it back there. */
        window?: string;
        show?: boolean;
        /** false: grant the opener nothing, so it asks for its read as usual (a link's open, #310). */
        grant?: boolean;
      };
      const asker = hub.apps.find((p) => p.id === from.caller);
      const chosen =
        path ??
        (pickFile
          ? await pickFile(filterFor(hub.policy.files, asker))
          : await pickFileChoice(
              commands,
              say("filesOpen"),
              recent.map((r) => ({ id: r.path, label: baseName(r.path), detail: r.path })),
              true,
            ));
      if (!chosen) return null;
      // The host's picker alone says the person chose: the palette's list answers to commands too.
      const picked = path === undefined && pickFile !== undefined && asker !== undefined;
      const chose = personChose(from, app, picked) && grant !== false;
      const { caller } = from;
      return open(chosen, app, show !== false, chose, caller, caller ? undefined : window);
    },
    ["find-file"],
    OPEN_FOR_AGENTS,
  );
  define(
    "desk.files.recent",
    "filesRecent",
    async (_args, { caller }) => {
      if (caller?.startsWith("agent:")) return recent;
      const path = await pickFileChoice(
        commands,
        say("filesRecentPick"),
        recent.map((r) => ({ id: r.path, label: baseName(r.path), detail: r.path })),
      );
      return path ? open(path) : null;
    },
    ["recentf", "history"],
    WORKSPACE_TOOLS.filesRecent,
  );
  define(
    "desk.files.save",
    "filesSave",
    async (args, { caller }) => {
      if (caller?.startsWith("agent:") && !(args as { buffer?: string } | undefined)?.buffer)
        throw new CommandError("failed", "Give a file buffer ID from desk.buffers.list");
      const buffer = fileBuffer(args);
      await choices.save(buffer, caller);
      await ctx.request(windowOf(buffer), "desk.files.save", {
        buffer: buffer.id,
        path: buffer.path,
      });
      list.update(buffer.id, { modified: false });
      savedAt.set(buffer.path, Date.now());
      const title = say("filesSaved", { name: buffer.name });
      notify({ caller: "desk", title, level: "success" });
      return buffer.id;
    },
    ["save-buffer", "write"],
    WORKSPACE_TOOLS.fileSave,
  );
  define("desk.files.revert", "filesRevert", revert, ["revert-buffer"]);
  define(
    "desk.files.changed",
    "filesChangedCommand",
    fileChanges({ hub, list, notify, savedAt, read, revert: (id) => revert({ buffer: id }), say }),
    ["auto-revert"],
  );

  return {
    openerFor: (path) => opener(hub.policy.files, path),
    recent: () => [...recent],
    load: async () => {
      const [stored, kept] = await Promise.all(
        [RECENT_KEY, AUTOLOADED_KEY].map((key) =>
          bridge.call("store.get", { key }).catch(() => ({})),
        ),
      );
      const value = (stored as { value?: unknown }).value;
      if (Array.isArray(value)) recent = value as RecentFile[];
      else if (value !== undefined && value !== null) {
        await bridge.call("store.set", { key: `${RECENT_KEY}.broken`, value }).catch(() => {});
        await bridge.call("store.set", { key: RECENT_KEY, value: [] }).catch(() => {});
        broken?.(RECENT_KEY);
      }
      const apps = (kept as { value?: unknown }).value;
      if (Array.isArray(apps)) {
        for (const app of apps) if (typeof app === "string") autoloaded.add(app);
      }
    },
    settle: () => {
      for (const app of [...autoloaded]) {
        // Turned off since (by hand, or while Desk was not running): no longer the desk's. One
        // missing now keeps its note until it is back or gone for good (ADR 0963).
        if (hub.apps.find((p) => p.id === app)?.enabled === true) release(app);
        else if (!hub.missing(app) && autoloaded.delete(app)) keepAutoloaded();
      }
    },
    dispose: offs.dispose,
  };
}

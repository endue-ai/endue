/**
 * desk.session (desktop.el, savehist): keep the desk as it was across restarts. The files open in
 * buffers, the surface in use, the notification history and the parts a host keeps (the shell's
 * desktops and windows) are kept with store.set whenever they change, and put back after the
 * apps have mounted. The grid layout older records keep is read as nothing (ADR 0160). A record that cannot be put back is kept as
 * `session.broken` and the desk starts empty (ADR 0061); in safe mode the record waits untouched.
 * The files and free windows of an app the desk does not hold wait in the record for it
 * (`session-kept.ts`, ADR 0963). A long history of notices never keeps the rest from being saved
 * (`session-fit.ts`).
 */
import type { CommandRisk } from "@endue-ai/bridge";
import { WORKSPACE_TOOLS } from "../agent-specs";
import { windowOf } from "../buffers";
import type { AgentSpec, CommandHandler } from "../commands";
import type { Notice } from "../notify";
import { now, phase } from "../timing";
import type { BuffersPolicy } from "./buffers";
import { type DeskContext, disposer, type Installed } from "./context";
import { fitting } from "./session-fit";
import { Carried, CarriedWindows } from "./session-kept";
import { type PolicyKey, policyWords } from "./words";

export const SESSION_KEY = "session";
/** Changes coalesce for this long before they are saved. */
const SAVE_DELAY_MS = 250;

export interface SavedSession {
  version: 1;
  /**
   * File buffers with the window of their app each is in (ADR 0212), least recently used first, so
   * reopening them in order ends on the last one.
   */
  files: SavedFile[];
  focused: string | null;
  notices: Notice[];
  /** What each part kept, by part name. */
  parts?: Record<string, unknown>;
}

/** A file buffer as the record keeps it. */
type SavedFile = { path: string; app: string; window?: string };

/** A piece of state kept in the session record beside the desk's own. */
export interface SessionPart {
  /**
   * What the part keeps. A `shows` list of surface ids in it names the surfaces it shows (the
   * shell's open windows, #76): they mount at the next start instead of starting asleep (`shows`).
   * A `slots` record by surface id says where each sits; those of an app the desk does not hold
   * are kept for it (ADR 0963). An `away` list names those it has put away, which start asleep.
   */
  save(): unknown;
  restore(value: unknown): void;
  /** Hear when the part changed, so the session is saved soon. */
  onChange(listener: () => void): () => void;
}

export interface SessionActions {
  focus(id: string): void;
  focused(): string | null;
  notices(): Notice[];
  restoreNotices(notices: Notice[]): void;
}

export interface SessionPolicy extends Installed {
  /** Something worth keeping changed: save soon. */
  changed(): void;
  /** Put the saved session back (once, after the apps mounted), if desk.session says so. */
  restore(): Promise<void>;
  /**
   * The surfaces a restore would put back (#590): the windows of the saved files, the surface in use
   * and those the saved parts name in their `shows` (#76). None when no saved session would be put
   * back (ADR 0456); undefined in safe mode, which has none to go by.
   */
  shows(): Promise<ReadonlySet<string> | undefined>;
  /** The surfaces the saved parts have put away. */
  away(): Promise<ReadonlySet<string>>;
  save(): Promise<void>;
  /** Keep a part in the record; its saved value comes back on restore. Returns a function that drops it. */
  keep(name: string, part: SessionPart): () => void;
}

export interface SessionOptions {
  /** Safe mode: neither restore nor save, so the normal session waits for a normal start. */
  hold?: boolean;
  /** A store record (`session`) could not be put back and was kept as `<key>.broken`. */
  broken?(key: string): void;
}

/** Whether a stored record is a session this desk can put back. */
function restorable(value: Partial<SavedSession>): value is SavedSession {
  if (value.version !== 1) return false;
  return (
    (value.files === undefined || Array.isArray(value.files)) &&
    (value.notices === undefined || Array.isArray(value.notices))
  );
}

/** The surfaces the saved parts name in a list of theirs, read as data: the session knows no part. */
function partsName(parts: unknown, list: "shows" | "away"): unknown[] {
  if (typeof parts !== "object" || parts === null) return [];
  return Object.values(parts).flatMap((part) => {
    const ids = (part as { shows?: unknown; away?: unknown } | null)?.[list];
    return Array.isArray(ids) ? ids : [];
  });
}

const idsOf = (values: unknown[]) =>
  new Set(values.filter((id): id is string => typeof id === "string"));

export function installSession(
  ctx: DeskContext,
  buffers: BuffersPolicy,
  actions: SessionActions,
  options: SessionOptions = {},
): SessionPolicy {
  const { hub, bridge, win, surfaces } = ctx;
  const { commands, settings } = hub;
  const offs = disposer();
  let timer: number | undefined;
  // Saving waits until the saved session was read, so a fresh start never overwrites it.
  let restored = false;
  const parts = new Map<string, SessionPart>();
  // What the record names of apps the desk does not hold, kept for them (ADR 0963).
  const files = new Carried<SavedFile>(
    (file) => file.path,
    (file) => (typeof file.app === "string" ? file.app : undefined),
  );
  const windows = new Map<string, CarriedWindows>();
  const windowsOf = (name: string) => {
    const kept = windows.get(name) ?? new CarriedWindows();
    windows.set(name, kept);
    return kept;
  };

  // The surface in use under any overlay: one in use as the desk quits (a question, the palette) is
  // gone by the next start.
  let used: string | null = null;
  const inUse = () => {
    const id = actions.focused();
    if (!id || !surfaces.overlay(id)) used = id;
    return used;
  };

  const on = () => hub.enabled("desk.session");
  const snapshot = (): SavedSession =>
    fitting({
      version: 1,
      files: files.save(
        buffers.buffers
          .list()
          .filter((buffer) => buffer.path !== undefined)
          .map((buffer) => ({
            path: buffer.path as string,
            app: buffer.app,
            window: windowOf(buffer),
          }))
          .reverse(),
        hub,
      ),
      focused: inUse(),
      // A notice's picture is for the moment it shows, not for the store (ADR 0958).
      notices: settings.get("desk.session.save-history", true)
        ? actions
            .notices()
            .reverse()
            .map(({ picture: _, ...notice }) => notice)
        : [],
      parts: Object.fromEntries(
        [...parts].map(([name, part]) => [name, windowsOf(name).save(part.save(), hub)]),
      ),
    });

  const save = async () => {
    if (timer !== undefined) win.clearTimeout(timer);
    timer = undefined;
    if (!on() || !restored || !settings.get("desk.session.save", true)) return false;
    return bridge.call("store.set", { key: SESSION_KEY, value: snapshot() }).then(
      () => true,
      () => false,
    );
  };
  const changed = () => {
    inUse();
    if (timer !== undefined || !restored) return;
    timer = win.setTimeout(() => void save(), SAVE_DELAY_MS);
  };

  const read = async (): Promise<SavedSession | undefined> => {
    const stored = await bridge.call("store.get", { key: SESSION_KEY }).catch(() => ({}));
    const value = (stored as { value?: unknown }).value as Partial<SavedSession> | undefined;
    if (value === undefined || value === null || restorable(value)) return value ?? undefined;
    // Kept, not dropped: the desk starts empty and the person can still find what it held.
    await bridge.call("store.set", { key: `${SESSION_KEY}.broken`, value }).catch(() => {});
    await bridge.call("store.set", { key: SESSION_KEY, value: null }).catch(() => {});
    options.broken?.(SESSION_KEY);
    return undefined;
  };

  /**
   * The surface in use takes the keys (issue 163, finding 11): in the app its place in its section
   * (`pages/place.ts`) takes the page's focus, which the compositor gives the keys to (ADR 0150,
   * ADR 0160). A surface focused as it mounted, before its window was in the page, kept no focus,
   * and a window's section that has it keeps the keys with the desk's page. Only while the page's
   * focus is free or on that surface: a question or the intro that took it during the start keeps
   * it. A frame of this page has no place: there the section keeps the focus (frames/settle.ts).
   */
  const keys = () => {
    const id = actions.focused();
    const section = id ? surfaces.get(id) : undefined;
    if (!section?.isConnected || section.hidden) return;
    const place = section.querySelector<HTMLElement>(":scope > [data-surface-host]");
    const active = section.ownerDocument.activeElement;
    if (!place || (active && active !== section.ownerDocument.body && !section.contains(active)))
      return;
    place.focus({ preventScroll: true });
  };

  const restore = async () => {
    if (options.hold) return;
    const start = now();
    const saved = on() && settings.get("desk.session.restore", true) ? await read() : undefined;
    if (saved) {
      if (Array.isArray(saved.notices)) actions.restoreNotices(saved.notices);
      // Every file opens at once without showing, as each viewer may take a while to be ready; then
      // each shows in the saved order, once it and the files before it are open, so the last one
      // used ends in use whichever viewer was ready first. One that fails is skipped, and one with no
      // path never asks the person for a file. One of an app missing now waits for it (ADR 0963).
      const all = (saved.files ?? []).filter((file) => typeof file?.path === "string");
      files.restore(all, hub);
      const opened = all.filter((file) => !files.held(file, hub));
      const opening = opened.map((file) =>
        commands.run("desk.files.open", { ...file, show: false }).then(
          () => true,
          () => false,
        ),
      );
      for (const [index, file] of opened.entries()) {
        if (await opening[index]) await commands.run("desk.files.open", file).catch(() => {});
      }
      if (saved.focused && surfaces.get(saved.focused)) actions.focus(saved.focused);
      for (const [name, part] of parts) {
        if (!saved.parts || !(name in saved.parts)) continue;
        windowsOf(name).restore(saved.parts[name], hub);
        part.restore(saved.parts[name]);
      }
    }
    restored = true;
    keys();
    phase("session restore", start);
  };

  // Read on its own, before the apps mount: a record that cannot be put back shows nothing.
  const last = async (): Promise<Partial<SavedSession>> => {
    if (options.hold || !on() || !settings.get("desk.session.restore", true)) return {};
    const stored = await bridge.call("store.get", { key: SESSION_KEY }).catch(() => ({}));
    const saved = (stored as { value?: Partial<SavedSession> | null }).value;
    return saved && restorable(saved) ? saved : {};
  };
  const shows = async () => {
    if (options.hold) return undefined;
    const { files, focused, parts } = await last();
    const windows = (files ?? []).map((file) => file?.window ?? file?.app);
    return idsOf([...windows, focused, ...partsName(parts, "shows")]);
  };
  const away = async () => idsOf(partsName((await last()).parts, "away"));

  offs.add(buffers.buffers.onChange(changed));
  const onHide = () => void save();
  win.addEventListener("pagehide", onHide);
  offs.add(() => win.removeEventListener("pagehide", onHide));
  offs.add(() => {
    if (timer !== undefined) win.clearTimeout(timer);
  });

  const say = policyWords(ctx);
  const define = (
    id: string,
    title: PolicyKey,
    run: CommandHandler,
    options: { irreversible?: boolean; risk?: CommandRisk; agent?: AgentSpec } = {},
  ) =>
    offs.add(
      commands.define(id, {
        title: () => say(title),
        keywords: ["session", "desktop"],
        owner: "desk.session",
        run,
        ...options,
      }),
    );
  define(
    "desk.session.save",
    "sessionSave",
    async (_args, { caller }) => {
      const saved = await save();
      return caller?.startsWith("agent:") ? { saved } : snapshot();
    },
    { agent: WORKSPACE_TOOLS.sessionSave },
  );
  define("desk.session.restore", "sessionRestore", () => restore());
  define(
    "desk.session.forget",
    "sessionForget",
    async () => {
      await bridge.call("store.set", { key: SESSION_KEY, value: null });
    },
    { irreversible: true, risk: "destructive" },
  );

  const keep = (name: string, part: SessionPart) => {
    parts.set(name, part);
    const off = part.onChange(changed);
    return () => {
      off();
      if (parts.get(name) === part) parts.delete(name);
    };
  };

  return {
    changed,
    restore,
    shows,
    away,
    keep,
    dispose: offs.dispose,
    save: async () => {
      await save();
    },
  };
}

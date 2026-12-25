// The shelf beside the note: every note in ~/Notes, newest first, narrowed by a filter, with New,
// and for the note on screen auto-save, rename and delete. It talks to the desk only through
// commands and the bridge, and to the notes controller (notes.js) through its save and current.
// Opening a note runs desk.files.open from Notes itself, so the note opens in this window (ADR 0212).

import { caught } from "@endue-ai/ui";
import { createNoteActions, fileNameOf } from "./file-actions.js";
import { ROOT } from "./library.js";

export { fileNameOf };

/**
 * @typedef {import("@endue-ai/app-sdk").AppContext} AppContext
 * @typedef {{ path: string, name: string, title: string, modifiedAt?: string }} Shelved
 * @typedef {{ list(items: Shelved[], current: string | undefined, filter: string): void, mark(current: string | undefined): void, failed(error: unknown): void, confirming(on: boolean): void }} ShelfView
 * @typedef {{ save(buffer: string, ask?: boolean): Promise<unknown>, current(): { buffer: string, path: string, name: string, text: string, modified: boolean } | undefined, grants: ReturnType<typeof import("./grants.js").createGrants>, say(said: import("@endue-ai/ui").Status, act?: { label: string, run(): void }): void }} NotesApp
 * @typedef {{ shelved(): Promise<Shelved[]>, forget(path?: string): void, onChange(listener: () => void): void }} Library
 */

/** How long typing pauses before a note in ~/Notes saves itself. */
export const AUTOSAVE_MS = 800;
/** How long Delete waits for its confirmation. */
const CONFIRM_MS = 4000;
/** Changes on disk that come together refresh the shelf once. */
const REFRESH_MS = 250;

/** Notes in ~/Notes save themselves; any other file waits for Save (Mod+S). */
export const autosaves = (/** @type {string} */ path) => path.startsWith(`${ROOT}/`);

/**
 * @param {Pick<AppContext, "bridge" | "commands" | "messages">} ctx
 * @param {NotesApp} app
 * @param {Library} library
 * @param {ShelfView} view
 * @param {{ timers?: { set: typeof setTimeout, clear: typeof clearTimeout } }} [options]
 */
export function createShelf({ bridge, commands, messages }, app, library, view, options = {}) {
  const { t } = messages;
  const set = options.timers?.set ?? setTimeout;
  const clear = options.timers?.clear ?? clearTimeout;
  const actions = createNoteActions({ bridge, commands }, app.grants, t);
  /** @type {Shelved[]} */
  let items = [];
  /** What the shelf last listed, to draw it again only when that changed. */
  let known = "";
  /** The note the shelf marks. @type {string | undefined} */
  let marked;
  let filter = "";
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let saving;
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let refreshing;
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let confirm;

  const draw = () => {
    const words = filter.toLowerCase().split(/\s+/).filter(Boolean);
    const shown = items.filter((item) => {
      const hay = `${item.name} ${item.title}`.toLowerCase();
      return words.every((word) => hay.includes(word));
    });
    marked = app.current()?.path;
    view.list(shown, marked, filter);
  };

  const load = async () => {
    /** @type {unknown} */
    let failure;
    // What it listed before stays when this read fails.
    items = await library.shelved().catch((error) => {
      failure = error;
      return items;
    });
    view.failed(failure);
    const now = JSON.stringify(items);
    if (now === known) return;
    known = now;
    draw();
  };
  /** The shelf as ~/Notes is on disk now. */
  const refresh = () => {
    library.forget();
    return load();
  };
  const later = () => {
    clear(refreshing);
    refreshing = set(() => void load(), REFRESH_MS);
  };
  // A note made, changed or gone elsewhere shows here too.
  library.onChange(later);

  /** Run a command; a failure goes to the status line. */
  const attempt = async (/** @type {() => Promise<unknown>} */ work) => {
    try {
      await work();
    } catch (error) {
      app.say(caught(error));
    }
  };

  /** Finish an autosave quietly before leaving the note. */
  const flush = async () => {
    clear(saving);
    saving = undefined;
    const note = app.current();
    if (note?.modified && autosaves(note.path)) await attempt(() => app.save(note.buffer, false));
  };

  return {
    refresh,
    /** The person typed in the note on screen: a note in ~/Notes saves once the keys pause. */
    typed() {
      const note = app.current();
      if (!note || !autosaves(note.path)) return;
      clear(saving);
      saving = set(() => {
        saving = undefined;
        void attempt(async () => {
          await flush();
          library.forget(note.path);
          later();
        });
      }, AUTOSAVE_MS);
    },
    /** The note on screen changed: the shelf marks it. */
    shown() {
      const current = app.current()?.path;
      if (current === marked) return;
      marked = current;
      view.mark(current);
    },
    filter(/** @type {string} */ text) {
      filter = text;
      draw();
    },
    open: (/** @type {string} */ path) =>
      attempt(async () => {
        await flush();
        await commands.run("desk.files.open", { path });
      }),
    create: () =>
      attempt(async () => {
        await flush();
        await commands.run("endue.notes.new", {});
        await refresh();
      }),
    /** Give the note on screen a new file name in its folder; it stays open under that name. */
    rename: (/** @type {string} */ typed) =>
      attempt(async () => {
        const note = app.current();
        if (!note) return;
        if (note.modified) await app.save(note.buffer);
        await actions.rename(note.path, typed, note.buffer);
        await refresh();
      }),
    /** Escape on the press that confirms: the note is kept, and nothing waits any more. */
    keep() {
      if (confirm === undefined) return;
      clear(confirm);
      confirm = undefined;
      view.confirming(false);
    },
    /** Delete asks once more on the same button; the second press moves the note to the Trash. */
    remove: () =>
      attempt(async () => {
        const note = app.current();
        if (!note) return;
        if (confirm === undefined) {
          view.confirming(true);
          confirm = set(() => {
            confirm = undefined;
            view.confirming(false);
          }, CONFIRM_MS);
          return;
        }
        clear(confirm);
        confirm = undefined;
        view.confirming(false);
        clear(saving);
        saving = undefined;
        await actions.trash(note.path, note.buffer);
        // Undo writes the text on screen back, unless something took the name since (CT-22).
        const back = async () => {
          // Only "not found" means the name is free; any other answer leaves the file alone.
          const scope = app.grants.scopeFor("fs:read", note.path);
          const free = await bridge
            .call("fs.read", { path: note.path, encoding: "utf8", scope })
            .then(
              () => false,
              (/** @type {{ code?: string }} */ e) => e?.code === "not_found",
            );
          if (!free) return app.say(t("status.exists", { name: note.name }));
          await app.grants.write(note.path, note.text, { ask: true, exact: false });
          await actions.show(note.path);
          await refresh();
          app.say(t("status.back", { name: note.name }));
        };
        app.say(t("status.trashed", { name: note.name }), {
          label: t("status.undo"),
          run: () => void attempt(back),
        });
        await refresh();
      }),
    flush,
  };
}

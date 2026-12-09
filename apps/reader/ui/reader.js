// The reader without its DOM. It answers the desk's file and buffer requests (desk.files.visit,
// .revert, desk.buffers.show, .closed; .save is refused: the reader never writes), reads each file
// with SDK binary ranges (asking once for the folder when its grants do not cover it), opens it
// as a book (open.js), follows it with fs.watch, and keeps each file's
// position, zoom, bookmarks and notes in its store (marks.js). A file the desk lists and the frame
// lost (it slept, or its page loaded again) opens again, where it was when a sleep kept it (keep.js).
// The SDK's test host runs it with a recording view.
import { answerAgents } from "./agent.js";
import { whyOf } from "./formats/errors.js";
import { placeOf, readPlace } from "./keep.js";
import { createLinks } from "./links.js";
import { createLoading } from "./loading.js";
import { createMarking } from "./marking.js";
import { emptyMarks, loadMarks, saveMarks } from "./marks.js";
import { Coded, failed, formatName, t } from "./words.js";

/**
 * @typedef {import("@endue-ai/app-sdk").AppContext} AppContext
 * @typedef {import("@endue-ai/bridge").BridgeEvent} BridgeEvent
 * @typedef {import("@endue-ai/bridge").Permission} Permission
 * @typedef {import("./open.js").Book} Book
 * @typedef {import("./marks.js").At} At
 * @typedef {import("./marks.js").Marks} Marks
 * @typedef {{ buffer: string, path: string, name: string, size: number, book: Book } & Marks} ShownModel
 * @typedef {{ show(model: ShownModel | null): void, marks(model: ShownModel): void,
 *   status(text: string | (() => string), act?: { label: string, id?: string, run(): void }): void,
 *   focus(): void, progress?(value: import("./progress.js").Progress | null): void,
 *   go?(at: At): Promise<unknown>, zoom?(level: number | "fit"): number }} View
 * @typedef {ShownModel & { cancel(): void, watchId?: string, password?: string }} Open
 * @typedef {import("./keep.js").KeptPlace} KeptPlace
 */

const nameOf = (/** @type {string} */ path) => path.slice(path.lastIndexOf("/") + 1);
const folderOf = (/** @type {string} */ path) => {
  const slash = path.lastIndexOf("/");
  return slash < 0 ? path : path.slice(0, slash);
};
/** Everything under a folder, as a grant's path pattern. */
const UNDER = "/**";
/** @param {string} path @returns {{ permission: "fs:read", paths: string[] }} */
const scopeOf = (path) => ({ permission: "fs:read", paths: [`${folderOf(path)}${UNDER}`] });
/** The buffer and path the desk sends with every request. */
const requested = (/** @type {unknown} */ args) => {
  const { buffer, path } = /** @type {{ buffer?: unknown, path?: unknown }} */ (args ?? {});
  return {
    buffer: typeof buffer === "string" ? buffer : "",
    path: typeof path === "string" && path !== "" ? path : undefined,
  };
};

/** What the status line says once a file is open. */
const opened = (/** @type {{ name: string, book: Book }} */ { name, book }) => {
  if (book.kind === "pages") {
    const count = book.pages.length;
    const line = t("opened.pages", { name, format: formatName(book.format), count });
    return book.note ? `${line} ${book.note}` : line;
  }
  if (book.kind === "chapters")
    return t("opened.chapters", {
      name,
      format: formatName(book.format),
      count: book.chapters.length,
    });
  if (book.kind === "password") return t("unlock.locked");
  return t("opened.details", { name, why: whyOf(book) });
};

/** How long the last place waits before it is kept, while the person scrolls, turns pages or zooms. */
const POSITION_DELAY = 600;

/**
 * @param {Pick<AppContext, "bridge" | "commands" | "surface">} ctx
 * @param {View} view
 * @param {{ pdfjs?: () => Promise<object>, byteSource: typeof import("@endue-ai/app-sdk").byteSource,
 *   readBytes: typeof import("@endue-ai/app-sdk").readBytes, startWorker?: import("./djvu-client.js").StartWorker,
 *   keepFiles: typeof import("@endue-ai/app-sdk").keepFiles }} options
 */
export function createReader({ bridge, commands, surface }, view, options) {
  /** @type {Map<string, Open>} */
  const files = new Map();
  const loading = createLoading(bridge, view, options);
  const external = createLinks(bridge);
  let generation = 0;
  let openingBuffer;
  /** @type {Map<string, string>} */
  const watches = new Map();
  /** @type {string | null} */
  let shown = null;
  /** The file whose place waits to be kept. @type {{ file: Open, timer: ReturnType<typeof setTimeout> } | undefined} */
  let pending;
  // Put to sleep while nobody sees it, the reader keeps its files and comes back to them (ADR 0070).
  const kept = options.keepFiles(surface, {
    files: () => {
      flush();
      return [...files.values()].map((f) => ({
        buffer: f.buffer,
        path: f.path,
        place: placeOf(f),
      }));
    },
    shown: () => shown,
    readPlace,
  });
  /** Buffers this frame closed: a show of one does not open it again. @type {Set<string>} */
  const closed = new Set();
  /** The kept file of a buffer this frame does not hold yet. */
  const keptOf = (/** @type {string} */ buffer) => kept.files().find((f) => f.buffer === buffer);

  const model = (/** @type {Open} */ f) => {
    const { buffer, path, name, size, book, at, zoom, bookmarks, notes } = f;
    return { buffer, path, name, size, book, at, zoom, bookmarks, notes };
  };
  const current = () => (shown === null ? undefined : files.get(shown));
  const present = (/** @type {string} */ buffer) => {
    shown = buffer;
    const file = files.get(buffer);
    view.show(file ? model(file) : null);
    view.focus();
  };
  const held = (/** @type {string} */ buffer) => {
    const file = files.get(buffer);
    if (!file) throw new Error(`No file ${buffer}.`);
    return file;
  };
  const keep = (/** @type {Open} */ file) => saveMarks(bridge, file.path, file);
  const flush = () => {
    if (!pending) return;
    clearTimeout(pending.timer);
    const { file } = pending;
    pending = undefined;
    void keep(file);
  };
  const keepSoon = (/** @type {Open} */ file) => {
    if (pending?.file !== file) flush();
    clearTimeout(pending?.timer);
    pending = { file, timer: setTimeout(flush, POSITION_DELAY) };
  };
  const dispose = (file) => {
    file.cancel();
    Promise.resolve(
      file.book.kind === "pages" || file.book.kind === "chapters" ? file.book.close?.() : undefined,
    ).catch(() => {});
  };
  const forget = (/** @type {string} */ buffer) => {
    const file = files.get(buffer);
    if (!file) return;
    flush();
    if (file.watchId) watches.delete(file.watchId);
    files.delete(buffer);
    dispose(file);
  };

  const watch = async (/** @type {Open} */ file) => {
    await bridge.call("fs.watch", { path: file.path, scope: scopeOf(file.path) }).then(
      ({ watchId }) => {
        if (files.get(file.buffer) !== file) return;
        file.watchId = watchId;
        watches.set(watchId, file.buffer);
      },
      () => {},
    );
  };

  /** @param {string} name @param {(args: unknown) => unknown} handler */
  const answer = (name, handler) =>
    commands.on(name, async (args) => {
      try {
        await handler(args);
      } catch (error) {
        view.status(() => failed(error));
        throw error;
      }
    });

  /**
   * Open `path` as `buffer`: a visit, or a file the desk lists that this frame lost, at `place` when
   * a sleep kept one. Coming back from a sleep it neither asks for the folder nor takes the focus.
   * @param {string} buffer
   * @param {string} path
   * @param {{ place?: KeptPlace, waking?: boolean }} [how]
   */
  const opening = async (buffer, path, { place, waking = false } = {}) => {
    flush();
    const mine = ++generation;
    openingBuffer = buffer;
    const [openedFile, marks] = await Promise.all([
      loading.load(path, undefined, { ask: !waking }),
      loadMarks(bridge, path),
    ]).catch((error) => {
      // It did not open: a show of it may open it again.
      if (mine === generation) openingBuffer = undefined;
      throw error;
    });
    if (mine !== generation) {
      dispose(openedFile);
      throw new Coded(`Opening ${nameOf(path)} was cancelled.`, "error.cancelled", {
        name: nameOf(path),
      });
    }
    openingBuffer = undefined;
    forget(buffer);
    kept.take(buffer);
    closed.delete(buffer);
    const at = place ? { at: place.at, zoom: place.zoom } : {};
    /** @type {Open} */
    const file = { buffer, path, ...openedFile, ...marks, ...at };
    files.set(buffer, file);
    shown = buffer;
    view.show(model(file));
    if (!waking) view.focus();
    view.status(() => opened(file));
    // The watch the file had before the sleep still follows it.
    if (place?.watchId) {
      file.watchId = place.watchId;
      watches.set(place.watchId, buffer);
    } else await watch(file);
  };
  /**
   * The file on its way to open, if any: a show of it waits for it.
   * @type {{ buffer: string, done: Promise<boolean>, waking: boolean } | undefined}
   */
  let underway;
  /** @type {typeof opening} */
  const open = (buffer, path, how = {}) => {
    const done = opening(buffer, path, how);
    const settled = done.then(
      () => true,
      () => false,
    );
    underway = { buffer, done: settled, waking: how.waking === true };
    void settled.then(() => {
      if (underway?.done === settled) underway = undefined;
    });
    return done;
  };
  /** Open again a file the desk lists that this frame lost, unless it closed it itself. */
  const lost = (/** @type {string} */ buffer, /** @type {string | undefined} */ path) => {
    const from = path ?? keptOf(buffer)?.path;
    const missing = !files.has(buffer) && !closed.has(buffer) && openingBuffer !== buffer;
    return from && missing ? open(buffer, from, { place: keptOf(buffer)?.place }) : undefined;
  };

  answer("desk.files.visit", async (args) => {
    const { buffer, path } = requested(args);
    if (!buffer || !path) throw new Error("A visit needs a buffer and a path.");
    await open(buffer, path);
  });

  const revert = async (args) => {
    const { buffer, path: asked } = requested(args);
    const reopening = lost(buffer, asked);
    if (reopening) return reopening;
    const file = held(buffer);
    const next = await loading.load(asked ?? file.path, file.password);
    if (files.get(buffer) !== file) {
      dispose(next);
      return;
    }
    dispose(file);
    Object.assign(file, next);
    if (shown === buffer) {
      present(buffer);
      view.status(() => opened(file));
    }
  };
  answer("desk.files.revert", revert);

  answer("desk.files.save", () => {
    throw new Coded("Reader opens files read-only.", "error.readOnly");
  });

  answer("desk.buffers.show", async (args) => {
    const { buffer, path } = requested(args);
    // Its file still opening (the window coming back from a sleep, or a visit): shown once it is.
    // A visit that failed said so itself; a file that did not open as the window woke opens now.
    const before = underway?.buffer === buffer ? underway : undefined;
    const ok = before ? await before.done : true;
    const reopening = ok || before?.waking ? lost(buffer, path) : undefined;
    if (reopening) return reopening;
    generation++;
    loading.cancel();
    held(buffer);
    flush();
    // The desk follows visit with show; the existing view may still be decoding its first page.
    if (shown === buffer) return view.focus();
    present(buffer);
  });

  answer("desk.buffers.closed", (args) => {
    generation++;
    loading.cancel();
    const { buffer } = requested(args);
    closed.add(buffer);
    const wasKept = kept.take(buffer);
    if (openingBuffer === buffer && !files.has(buffer)) {
      openingBuffer = undefined;
      return;
    }
    if (wasKept && !files.has(buffer)) return;
    held(buffer);
    forget(buffer);
    if (shown !== buffer) return;
    shown = null;
    view.show(null);
  });

  bridge.onEvent((/** @type {BridgeEvent} */ event) => {
    if (event.event !== "fs.changed") return;
    const buffer = watches.get(event.data.watchId);
    const file = buffer === undefined ? undefined : files.get(buffer);
    if (file) commands.run("desk.files.changed", { path: file.path }).catch(() => {});
  });

  view.show(null);

  // Back from a sleep, the file that was on screen opens again where it was; the others open when
  // they are shown. A show of another file meanwhile goes first, and this one gives way quietly.
  const back = kept.shown === null ? undefined : keptOf(kept.shown);
  if (back) {
    const mine = generation + 1;
    open(back.buffer, back.path, { place: back.place, waking: true }).catch((error) => {
      if (generation === mine) view.status(() => failed(error));
    });
  }

  const marking = createMarking({
    current,
    keep,
    view,
    model,
    showing: (file) => files.get(file.buffer) === file && shown === file.buffer,
  });
  answerAgents(commands, {
    open: () => [...files.values()],
    shown: () => shown,
    go: view.go,
    zoom: view.zoom,
    marking,
  });

  return {
    reload: () => {
      const file = current();
      if (!file) return;
      return revert({ buffer: file.buffer, path: file.path }).catch((error) =>
        view.status(() => failed(error)),
      );
    },
    external: (url) =>
      external(url).catch((error) =>
        view.status(() =>
          t("error.link", { reason: error.message ?? error.code ?? t("error.unknown") }),
        ),
      ),
    /** Keep the place that waits to be kept now: the page is going away. */
    flush,
    /** The person moved in the book on screen. */
    moved(/** @type {At} */ at) {
      const file = current();
      if (!file) return;
      file.at = { unit: at.unit, offset: at.offset };
      keepSoon(file);
    },
    zoomed(/** @type {number} */ zoom) {
      const file = current();
      if (!file) return;
      file.zoom = zoom;
      keepSoon(file);
    },
    ...marking,
    /** Try a locked PDF's password; a wrong one shows the field again with a word about it. */
    async unlock(/** @type {string} */ password) {
      const file = current();
      if (file?.book.kind !== "password") return;
      view.status(() => t("unlock.opening"));
      const next = await loading.load(file.path, password);
      if (files.get(file.buffer) !== file) {
        dispose(next);
        return;
      }
      file.cancel();
      Object.assign(file, next);
      const { book } = next;
      // Held in memory for a revert, never kept in the store.
      if (book.kind !== "password") file.password = password;
      present(file.buffer);
      view.status(() => (book.kind === "password" ? t("unlock.rejected") : opened(file)));
    },
  };
}

export { emptyMarks };

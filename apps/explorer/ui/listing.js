// Listing the explorer's folders: one when the person opens it, many at a start or a refresh, and one
// again when the disk says it changed. Listings that come together are drawn together, and one that
// says what the tree already shows is not drawn at all.
import { createDisk } from "./disk.js";

/**
 * @typedef {import("@endue-ai/app-sdk").AppContext} AppContext
 * @typedef {import("./tree.js").Folder} Folder
 */

/** How long a listing waits for others before the tree is drawn. */
const TOGETHER_MS = 30;

/**
 * @param {{ bridge: AppContext["bridge"], rootOf(path: string): string | undefined,
 *   folders: Map<string, Folder>, expanded: ReadonlySet<string>,
 *   status: ReturnType<typeof import("./status.js").statusLine>, render(): void,
 *   debounceMs: number }} deps
 */
export function createListing({ bridge, rootOf, folders, expanded, status, render, debounceMs }) {
  /** @type {Map<string, ReturnType<typeof setTimeout>>} */
  const timers = new Map();
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let drawing;
  const drawSoon = () => {
    drawing ??= setTimeout(render, TOGETHER_MS);
  };
  /** The tree was drawn: what waited is on it. */
  const drawn = () => {
    clearTimeout(drawing);
    drawing = undefined;
  };

  /**
   * List one folder; a failure shows briefly on its row, and on the status line with why.
   * Resolves whether it listed.
   */
  const load = async (/** @type {string} */ path, draw = render) => {
    if (!folders.get(path)?.entries) {
      folders.set(path, { loading: true });
      draw();
    }
    try {
      const entries = await disk.list(path);
      const { shown, ...before } = folders.get(path) ?? {};
      status.listed(path);
      void disk.watch(path);
      if (draw === render || JSON.stringify(before) !== JSON.stringify({ entries })) {
        folders.set(path, { entries, ...(shown ? { shown } : {}) });
        draw();
      }
      return true;
    } catch (error) {
      const why = error instanceof Error ? error : new Error(String(error));
      const brief = /** @type {{ brief?: string }} */ (error)?.brief ?? "brief.list";
      const before = folders.get(path);
      folders.set(path, {
        ...(before?.entries ? { entries: before.entries } : {}),
        error: brief,
        reason: why,
      });
      status.failed(path, why, () => void load(path));
      draw();
      return false;
    }
  };

  /** List several; the tree shows them all when this resolves. */
  const loadAll = async (/** @type {string[]} */ paths) => {
    await Promise.all(paths.map((path) => load(path, drawSoon)));
    if (drawing !== undefined) render();
  };

  const changed = (/** @type {string} */ folder) => {
    // A closed folder lists again when it opens.
    if (!expanded.has(folder)) return void folders.delete(folder);
    clearTimeout(timers.get(folder));
    const reload = () => timers.delete(folder) && load(folder, drawSoon);
    timers.set(folder, setTimeout(reload, debounceMs));
  };
  const disk = createDisk(bridge, { rootOf, changed });

  return {
    disk,
    load: (/** @type {string} */ path) => load(path),
    loadAll,
    drawn,
    dispose: () => {
      drawn();
      for (const timer of timers.values()) clearTimeout(timer);
    },
  };
}

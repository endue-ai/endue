// The memory inspector's logic: what Eris remembers, through memory.* (ADR 0095), as any app with
// memory:read and memory:write would call it. The view and the question (the page's own dialog,
// ask.js) are handed in, so the tests drive it on the SDK's test host without a DOM.
import { emptyText, forgetAllQuestion, forgotText, rows } from "./model.js";

const READ = /** @type {const} */ ({ permission: "memory:read" });
const WRITE = /** @type {const} */ ({ permission: "memory:write" });
/** The most entries a page of the list shows. */
export const PAGE = 200;
/** How long a forgotten entry can be taken back before it is forgotten for good (ER-15). */
export const UNDO_MS = 6000;

/**
 * @typedef {import("./model.js").Filter} Filter
 * @typedef {import("./model.js").Row} Row
 * @typedef {{ rows: Row[], filter: Filter, query: string, editing: string | null, empty: string, more: boolean }} Shown
 * @typedef {{ show(shown: Shown): void,
 *   status(text: string, lasting?: boolean, act?: { label: string, run(): void }): void }} View
 * @typedef {import("@endue-ai/app-sdk").AppBridge} Bridge
 */

/**
 * A write's params, without the scope every write has.
 * @template T
 * @typedef {T extends unknown ? Omit<T, "scope"> : never} Write
 */

/**
 * @param {{ bridge: Bridge, commands?: import("@endue-ai/app-sdk").AppCommands, messages: import("@endue-ai/app-sdk").AppMessages }} ctx
 * @param {View} view
 * @param {(question: import("./ask.js").Question) => Promise<boolean>} ask  the page's dialog (ask.js)
 */
export function createMemory(ctx, view, ask) {
  const { bridge, messages } = ctx;
  /** @type {(id: string, params?: Record<string, string | number>) => string} */
  const t = (id, params) => messages.t(id, params);
  const words = { t, language: () => messages.language() };
  /** @type {Filter} */
  let filter = "all";
  let query = "";
  /** @type {string | null} */
  let editing = null;
  /** @type {Row[]} */
  let shown = [];
  let more = false;
  let generation = 0;
  /**
   * Entries forgotten on screen whose forget waits for the Undo window to end.
   * @type {Map<string, ReturnType<typeof setTimeout>>}
   */
  const pending = new Map();

  const kind = (/** @type {Filter} */ value) => (value === "all" ? {} : { kind: value });

  const draw = () =>
    view.show({
      rows: shown,
      filter,
      query,
      editing,
      empty: emptyText(filter, query, words),
      more,
    });

  const read = async (
    /** @type {Filter} */ filter,
    /** @type {string} */ query,
    /** @type {number} */ limit,
  ) => {
    const scope = { ...kind(filter), limit, scope: READ };
    if (!query) {
      const page = await bridge.call("memory.list", scope);
      return { entries: rows(page.entries, words), more: page.next !== undefined };
    }
    const { hits } = await bridge.call("memory.search", { ...scope, query });
    const snippets = new Map(hits.map((hit) => [hit.entry.id, hit.snippet]));
    return {
      entries: rows(
        hits.map((hit) => hit.entry),
        words,
        snippets,
      ),
      more: false,
    };
  };

  /** Read the list (or the search) again, dropping answers a later load overtook. */
  const load = async () => {
    const mine = ++generation;
    try {
      const page = await read(filter, query, query ? 100 : PAGE);
      if (mine !== generation) return;
      shown = page.entries.filter((row) => !pending.has(row.id));
      more = page.more;
      if (editing && !shown.some((row) => row.id === editing)) editing = null;
      draw();
    } catch (error) {
      if (mine === generation) view.status(t("status.readFailed", { why: message(error) }), true);
    }
  };

  /**
   * Run a write, say how it went, and read the list again.
   * @template {"memory.remember" | "memory.forget"} M
   * @param {M} method
   * @param {Write<import("@endue-ai/app-sdk").ParamsOf<M>>} params
   * @param {(answer: import("@endue-ai/app-sdk").ResultOf<M>) => string} done
   */
  const write = async (method, params, done) => {
    try {
      const answer = await bridge.call(method, /** @type {any} */ ({ ...params, scope: WRITE }));
      view.status(done(answer));
    } catch (error) {
      view.status(t("status.failed", { why: message(error) }), true);
    }
    await load();
  };

  /** The Undo window ended: forget the entry for good. */
  const commit = async (/** @type {string} */ id) => {
    clearTimeout(pending.get(id));
    if (!pending.delete(id)) return;
    try {
      await bridge.call("memory.forget", { id, scope: WRITE });
    } catch (error) {
      view.status(t("status.failed", { why: message(error) }), true);
    }
    await load();
  };
  /** Undo: the entry was never forgotten, so it simply comes back. */
  const undo = async (/** @type {string} */ id) => {
    clearTimeout(pending.get(id));
    if (!pending.delete(id)) return;
    view.status(t("status.kept"));
    await load();
  };

  const off = bridge.onEvent((event) => {
    if (event.event === "memory.changed") void load();
  });
  const stopFind = ctx.commands?.on("endue.memory.find", async (raw) => {
    const { query: input, kind: requested } = /** @type {{ query?: unknown, kind?: unknown }} */ (
      raw ?? {}
    );
    if (
      requested !== undefined &&
      requested !== "all" &&
      requested !== "fact" &&
      requested !== "episode"
    )
      throw new Error("Choose the memory kind: all, fact or episode.");
    return read(requested ?? "all", typeof input === "string" ? input.trim() : "", 50);
  });
  const stopForget = ctx.commands?.on("endue.memory.forget", (raw) => {
    const { id } = /** @type {{ id?: unknown }} */ (raw ?? {});
    if (typeof id !== "string" || !id.trim()) throw new Error("Give the id of one memory entry.");
    return bridge.call("memory.forget", { id, scope: WRITE });
  });

  return {
    ready: load(),
    /** Show one kind, or everything. */
    filter(/** @type {Filter} */ next) {
      filter = next;
      return load();
    },
    /** Show only what matches `words`; empty words show the list again. */
    search(/** @type {string} */ words) {
      query = words.trim();
      return load();
    },
    edit(/** @type {string} */ id) {
      editing = id;
      draw();
    },
    cancel() {
      editing = null;
      draw();
    },
    /** Keep new words for the fact `id`. */
    save(/** @type {string} */ id, /** @type {string} */ text) {
      if (!text.trim()) return Promise.resolve(view.status(t("status.needWords")));
      editing = null;
      return write("memory.remember", { id, text: text.trim() }, () => t("status.saved"));
    },
    /** Keep a new fact in the person's words. */
    add(/** @type {string} */ text) {
      if (!text.trim()) return Promise.resolve();
      return write("memory.remember", { text: text.trim() }, () => t("status.added"));
    },
    /**
     * Forget one entry: it leaves the list at once with Undo on the status line, and is forgotten
     * for good (a tombstone, ADR 0443) only when the Undo window ends (ER-15).
     */
    forget(/** @type {string} */ id) {
      if (pending.has(id)) return Promise.resolve();
      const timer = setTimeout(() => void commit(id), UNDO_MS);
      pending.set(id, timer);
      shown = shown.filter((row) => row.id !== id);
      draw();
      view.status(t("status.forgotten"), false, {
        label: t("status.undo"),
        run: () => void undo(id),
      });
      return Promise.resolve();
    },
    /** Forget every entry of the kind shown, once the person says yes in the page's dialog. */
    async forgetAll() {
      // The kind the question named, whatever the list shows by the time the person answers.
      const asked = filter;
      const params = { all: /** @type {const} */ (true), ...kind(filter) };
      // A forget still waiting for its Undo goes through first, so the count and Undo stay true.
      await Promise.all([...pending.keys()].map(commit));
      if (!(await ask(forgetAllQuestion({ filter, count: shown.length, more, query }, words))))
        return;
      await write("memory.forget", params, (answer) => forgotText(asked, answer.forgotten, words));
    },
    /** The page closes: what was forgotten on screen is forgotten for good, as the person saw. */
    /** The desk's language changed: the rows' dates and the list's own words are made again. */
    words: () => load(),
    dispose() {
      for (const id of [...pending.keys()]) void commit(id);
      off();
      stopFind?.();
      stopForget?.();
    },
  };
}

function message(error) {
  return error instanceof Error ? error.message : String(error);
}

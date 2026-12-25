// The Mac's windows, live: the list again every LIST_MS while the page is seen, a picture of one
// window at a time in turn, a press that brings the real window in front of the desk, and the
// windows' places kept and put back. The calls are the core's computer.* under the app's own
// computer:see and computer:control; the first refused one asks the person once. A card can also stay
// on the desk as a picture window of its own (`picture.js`).
import { caught, worded } from "@endue-ai/ui";
import { pictureOf, readQueue } from "./pictures.js";
import { placesOf, putBack, readPlaces } from "./places.js";
import { allCards, cardsOf } from "./windows.js";

export const SEE = { permission: "computer:see" };
export const CONTROL = { permission: "computer:control" };
/** How often the list is read while the page is seen. */
export const LIST_MS = 2000;
/** The rest between two calls: about three pictures a second, one window at a time. */
export const GAP_MS = 250;
/** A card's picture: twice a card's width, so it is sharp on a Retina display. */
export const SHOT = { maxWidth: 480, maxHeight: 360 };
/** The desk's command that opens another window of the app, for a picture. */
export const OPEN = "desk.apps.open";

/**
 * @typedef {import("./windows.js").Group} Group
 * @typedef {import("./windows.js").Card} Card
 * @typedef {"unsupported" | "denied" | "failed"} Problem
 * @typedef {string | import("@endue-ai/ui").ErrorPanel} Status what the status line says
 * @typedef {{ screen: boolean, access: boolean }} Os
 * @typedef {{
 *   cards(groups: Group[], shots: ReadonlyMap<number, string>): void,
 *   shot(id: number, url: string): void,
 *   problem(kind: Problem | undefined, error?: unknown): void,
 *   os(os: Os): void,
 *   loading(on: boolean): void,
 *   status(said: Status): void,
 * }} View
 * @typedef {{ set(run: () => void, ms: number): unknown, clear(timer: unknown): void }} Timers
 */

/** The error code of a refused bridge call, or "". */
export const codeOf = (/** @type {unknown} */ error) =>
  error && typeof error === "object" && "code" in error ? String(error.code) : "";

/**
 * A bridge call that asks the person for its scope the first time it is refused, then tries once
 * more; `asked` holds the permissions asked in this run, each asked once.
 * @param {any} ctx
 * @param {Set<string>} asked
 */
export function asker(ctx, asked) {
  return async (
    /** @type {string} */ method,
    /** @type {object} */ params,
    /** @type {{ permission: string }} */ scope,
  ) => {
    try {
      return await ctx.bridge.call(method, params);
    } catch (error) {
      if (codeOf(error) !== "permission_denied" || asked.has(scope.permission)) throw error;
      asked.add(scope.permission);
      const why = ctx.messages.t(scope === SEE ? "why.see" : "why.control");
      const { granted } = await ctx.perm.request(scope, why, "always");
      if (!granted) throw error;
      return ctx.bridge.call(method, params);
    }
  };
}

/**
 * @param {any} ctx the app's context
 * @param {View} view
 * @param {{ timers?: Timers, now?: () => number }} [options]
 */
export function createLive(ctx, view, options = {}) {
  const t = ctx.messages.t;
  const timers = options.timers ?? {
    set: (run, ms) => setTimeout(run, ms),
    clear: (timer) => clearTimeout(/** @type {any} */ (timer)),
  };
  const now = options.now ?? Date.now;
  /** @type {Group[]} */
  let groups = [];
  /** @type {Map<number, string>} */
  const shots = new Map();
  /** Away windows whose picture was tried: they are not shot again until they come back. */
  const tried = new Set();
  let listedAt = Number.NEGATIVE_INFINITY;
  let turn = 0;
  /** @type {unknown} */
  let timer;
  let running = false;
  let busy = false;
  /** @type {Os} */
  let os = { screen: true, access: true };
  /** The desk permissions asked for in this run: each is asked once, until the person presses Allow. */
  const asked = new Set();

  const call = asker(ctx, asked);

  const list = async () => {
    const answer = await call("computer.windows", { all: true, scope: SEE }, SEE);
    groups = cardsOf(answer.windows ?? []);
    listedAt = now();
    const here = new Set(allCards(groups).map((card) => card.id));
    for (const id of [...shots.keys()]) if (!here.has(id)) shots.delete(id);
    for (const card of allCards(groups)) if (!card.away) tried.delete(card.id);
    view.cards(groups, shots);
  };

  /** The next window to picture: those on screen in turn; one away only once. */
  const next = () => {
    const due = allCards(groups).filter((card) => !card.away || !tried.has(card.id));
    if (due.length === 0) return undefined;
    turn %= due.length;
    return due[turn++];
  };

  const shoot = async (/** @type {Card} */ card) => {
    if (card.away) tried.add(card.id);
    try {
      const params = { target: { window: card.id }, ...SHOT, scope: SEE };
      const shot = await ctx.bridge.call("computer.screenshot", params);
      const url = `data:${shot.mediaType};base64,${shot.image}`;
      shots.set(card.id, url);
      view.shot(card.id, url);
    } catch {
      // Closed between the list and the picture, or it refuses: the card keeps what it showed.
    }
  };

  /** A refusal that no retry mends stops the page and says why; anything else waits a turn. */
  const fail = (/** @type {unknown} */ error) => {
    const code = codeOf(error);
    if (code === "unsupported" || code === "permission_denied") {
      view.problem(code === "unsupported" ? "unsupported" : "denied", error);
      stop();
      return true;
    }
    view.problem("failed", error);
    return false;
  };

  /** Why the real window of `app` did not come forward. @returns {Status} */
  const notForward = (/** @type {unknown} */ error, /** @type {string} */ app) => {
    const code = codeOf(error);
    if (code === "not_found") return { text: t("press.gone", { app }), tone: "warning" };
    const title = t("press.failed", { app });
    if (code === "permission_denied") return { title, error };
    if (os.access) return { title, error, fix: t("press.dock") };
    return { title, error, fix: t("press.access"), tone: "attention", icon: "lock" };
  };

  /**
   * One of the page's own actions, which a command runs too: what failed is said on the status line
   * and thrown to who asked.
   * @template T
   * @param {string} failed the message that says it did not go
   * @param {() => Promise<T>} act
   */
  const doing = async (failed, act) => {
    try {
      return await act();
    } catch (error) {
      view.status(caught(error, t(failed)));
      throw worded(t(failed), error);
    }
  };

  const step = async () => {
    timer = undefined;
    if (!running) return;
    busy = true;
    try {
      if (now() - listedAt >= LIST_MS) {
        await list();
        view.problem(undefined);
      } else if (os.screen) {
        const card = next();
        if (card) await shoot(card);
      }
    } catch (error) {
      if (fail(error)) return;
    } finally {
      busy = false;
    }
    if (running) timer = timers.set(() => void step(), GAP_MS);
  };

  const start = () => {
    if (running) return;
    running = true;
    if (!busy) timer = timers.set(() => void step(), 0);
  };

  function stop() {
    running = false;
    if (timer !== undefined) timers.clear(timer);
    timer = undefined;
  }

  return {
    /** Read the OS permissions and the list once; `start` keeps it live. */
    async load() {
      view.loading(true);
      try {
        const status = await call("computer.permissions.status", { scope: SEE }, SEE);
        os = { screen: status.screenRecording, access: status.accessibility };
        view.os(os);
        await list();
        view.problem(undefined);
      } catch (error) {
        fail(error);
      } finally {
        view.loading(false);
      }
    },
    start,
    stop,
    /** The person pressed Allow after refusing: ask again and read the list. */
    async allow() {
      asked.clear();
      await this.load();
      if (groups.length || os.screen) start();
    },
    /** The OS permission's own prompt, or its pane in System Settings when it was asked before. */
    async askOs(/** @type {"screen-recording" | "accessibility"} */ permission) {
      const params = { permission, scope: SEE };
      const { granted } = await ctx.bridge.call("computer.permissions.request", params);
      if (!granted) await ctx.bridge.call("computer.permissions.open", params);
      await this.load();
    },
    /** Bring the real window in front of the desk, its app with it, as a click on it would. */
    async press(/** @type {number} */ id) {
      const card = allCards(groups).find((c) => c.id === id);
      if (!card) return;
      try {
        await call("computer.windows.act", { window: id, act: "raise", scope: CONTROL }, CONTROL);
        view.status(t("press.done", { app: card.app }));
      } catch (error) {
        view.status(notForward(error, card.app));
      }
      listedAt = Number.NEGATIVE_INFINITY;
    },
    /** Keep where every window on screen is now. */
    keep: () =>
      doing("keep.failed", async () => {
        await list();
        const places = placesOf(allCards(groups));
        await ctx.settings.set("places", places);
        const text = t("keep.done", { count: places.length });
        view.status(text);
        return { kept: places.length, text };
      }),
    /** Put every kept window back where it was kept. */
    putBack: () =>
      doing("back.failed", async () => {
        const places = readPlaces(await ctx.settings.get("places"));
        if (places.length === 0) {
          const text = t("back.none");
          view.status(text);
          return { moved: 0, missing: 0, refused: 0, text };
        }
        await list();
        const { moves, missing } = putBack(places, allCards(groups));
        let moved = 0;
        let refused = 0;
        for (const move of moves) {
          try {
            const act = { window: move.window, scope: CONTROL };
            const frame = { ...act, act: "frame", frame: move.frame };
            if (move.away) await call("computer.windows.act", { ...act, act: "restore" }, CONTROL);
            await call("computer.windows.act", frame, CONTROL);
            moved += 1;
          } catch (error) {
            if (codeOf(error) === "permission_denied") throw error;
            refused += 1;
          }
        }
        const parts = [t("back.done", { count: moved })];
        if (missing.length) parts.push(t("back.missing", { count: missing.length }));
        if (refused) parts.push(t("back.refused", { count: refused }));
        const text = parts.join(" ");
        view.status(refused > 0 ? { text, tone: "warning" } : text);
        listedAt = Number.NEGATIVE_INFINITY;
        return { moved, missing: missing.length, refused, text };
      }),
    /**
     * Keep a window on the desk as a picture: queue it for the next window of this app and open
     * one, which takes it (`pictures.js`).
     */
    async pin(/** @type {number} */ id) {
      const card = allCards(groups).find((c) => c.id === id);
      if (!card) return;
      try {
        const queue = readQueue(await ctx.settings.get("opening"), now());
        await ctx.settings.set("opening", [...queue, { ...pictureOf(card), at: now() }]);
        await ctx.commands.run(OPEN, { app: ctx.appId, another: true });
        view.status(t("pin.done", { app: card.app }));
      } catch (error) {
        view.status(caught(error, t("pin.failed", { app: card.app })));
      }
    },
    /** What the page shows now, for the view after the language changes. */
    groups: () => groups,
    shots: () => /** @type {ReadonlyMap<number, string>} */ (shots),
  };
}

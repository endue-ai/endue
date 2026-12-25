// One Mac window kept on the desk as a picture: a window of this app that shows the Mac window it
// took (`pictures.js`), live while the page is seen. A press puts the real window where the picture
// is drawn, at its size, and brings it in front of the desk; a click on the desk brings the desk
// back over it, and the picture shows again. Where the picture is on the screen comes from the desk
// (`desk.windows.body`: where this window's page is drawn, after it glides it into sight at 100%)
// and from the desk's own window in the Mac's list (`screen.js`).
import { caught } from "@endue-ai/ui";
import { asker, CONTROL, codeOf, GAP_MS, LIST_MS, SEE } from "./live.js";
import { claim, findWindow, pictureOf, readPictures, readQueue } from "./pictures.js";
import { containOf, deskWindowOf, onDesk, toScreen, windowSize } from "./screen.js";

/** Where a window of the desk is drawn; with `sight`, brought into sight at 100% first. */
export const BODY = "desk.windows.body";
/** Gives a window of the desk a size. */
export const RESIZE = "desk.windows.resize";
/** The widest picture taken: sharp on a Retina display for all but the largest windows. */
export const SHARPEST = 1600;

/**
 * @typedef {import("./pictures.js").Picture} Picture
 * @typedef {import("./windows.js").MacWindow} MacWindow
 * @typedef {import("./live.js").Timers} Timers
 * @typedef {{ x: number, y: number, w: number, h: number }} Box
 * @typedef {{ w: number, h: number, ratio: number }} Inner
 * @typedef {{
 *   show(picture: Picture, window: MacWindow | undefined): void,
 *   shot(url: string): void,
 *   gone(on: boolean): void,
 *   status(said: import("./live.js").Status): void,
 *   box(): Box & { natural?: { w: number, h: number } },
 *   strip(): number,
 * }} PictureView
 */

/**
 * The picture this window shows, if it is a picture window: the next queued one, which it takes,
 * else its own from before. The settings change only when it takes one.
 * @param {any} ctx
 * @param {number} now
 * @returns {Promise<{ picture?: Picture, took: boolean }>}
 */
export async function claimFor(ctx, now) {
  if (ctx.instance === ctx.appId) return { took: false };
  const pictures = readPictures(await ctx.settings.get("pictures"));
  const queue = readQueue(await ctx.settings.get("opening"), now);
  const got = claim(pictures, queue, ctx.instance);
  if (got.took) {
    await ctx.settings.set("pictures", got.pictures);
    await ctx.settings.set("opening", got.queue);
  }
  return { ...(got.picture ? { picture: got.picture } : {}), took: got.took };
}

/**
 * @param {any} ctx the app's context
 * @param {PictureView} view
 * @param {Picture} first the picture this window took
 * @param {{ timers?: Timers, now?: () => number, inner?: () => Inner }} [options]
 */
export function createPicture(ctx, view, first, options = {}) {
  const t = ctx.messages.t;
  const timers = options.timers ?? {
    set: (run, ms) => setTimeout(run, ms),
    clear: (timer) => clearTimeout(/** @type {any} */ (timer)),
  };
  const now = options.now ?? Date.now;
  const inner =
    options.inner ??
    (() => ({ w: innerWidth, h: innerHeight, ratio: globalThis.devicePixelRatio || 1 }));
  /** The desk permissions asked for: each once, until the person presses Try again. */
  const asked = new Set();
  const call = asker(ctx, asked);
  let picture = first;
  /** @type {MacWindow | undefined} */
  let window;
  let listedAt = Number.NEGATIVE_INFINITY;
  /** A window away from the screen is pictured once, until it comes back. */
  let shotAway = false;
  /** @type {unknown} */
  let timer;
  let running = false;
  let busy = false;

  const list = async () => {
    const answer = await call("computer.windows", { all: true, scope: SEE }, SEE);
    listedAt = now();
    return /** @type {MacWindow[]} */ (answer.windows ?? []);
  };

  /** Keep the picture under this window's key, so it is found again after a restart. */
  const keep = async () => {
    const pictures = readPictures(await ctx.settings.get("pictures"));
    await ctx.settings.set("pictures", { ...pictures, [ctx.instance]: picture });
  };

  /** Find the Mac window again: its id is new once its app restarted, its title changes. */
  const follow = async (/** @type {MacWindow[]} */ windows) => {
    const found = findWindow(picture, windows);
    if (found && (found.id !== picture.window || (found.title ?? "") !== picture.title)) {
      picture = pictureOf(found);
      await keep().catch(() => {});
    }
    if (found?.onScreen) shotAway = false;
    window = found;
    view.gone(!found);
    view.show(picture, found);
  };

  const shoot = async (/** @type {MacWindow} */ target) => {
    if (!target.onScreen) shotAway = true;
    const size = inner();
    const params = {
      target: { window: target.id },
      maxWidth: Math.min(SHARPEST, Math.round(size.w * size.ratio)),
      maxHeight: Math.min(SHARPEST, Math.round(size.h * size.ratio)),
      scope: SEE,
    };
    try {
      const shot = await ctx.bridge.call("computer.screenshot", params);
      view.shot(`data:${shot.mediaType};base64,${shot.image}`);
    } catch {
      // Closed between the list and the picture: the next list says so.
    }
  };

  /** The page's window takes the Mac window's size, at the screen's points, once, when it opens. */
  const takeSize = async (/** @type {MacWindow[]} */ windows, /** @type {MacWindow} */ target) => {
    const desk = deskWindowOf(windows);
    if (!desk) return;
    const body = await ctx.commands.run(BODY, { window: ctx.instance });
    const size = windowSize(target.bounds, body.page, desk, view.strip());
    await ctx.commands.run(RESIZE, { window: ctx.instance, ...size });
  };

  /** A refusal no retry mends stops the picture and says why; anything else waits a turn. */
  const fail = (/** @type {unknown} */ error) => {
    const code = codeOf(error);
    if (code !== "unsupported" && code !== "permission_denied") return false;
    view.status(
      code === "unsupported"
        ? { title: t("problem.unsupported"), cause: t("problem.unsupportedBody"), tone: "warning" }
        : { title: t("problem.denied"), error, retry: () => void again() },
    );
    stop();
    return true;
  };
  /** After a refusal: ask again, and go on once the person allows it. */
  const again = async () => {
    asked.clear();
    view.status("");
    if (await load(false)) start();
  };

  const step = async () => {
    timer = undefined;
    if (!running) return;
    busy = true;
    try {
      if (now() - listedAt >= LIST_MS) await follow(await list());
      else if (window && (window.onScreen || !shotAway)) await shoot(window);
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

  /** Where the picture is drawn on the Mac's screen, in points. */
  const frameOn = async (/** @type {MacWindow} */ desk, /** @type {any} */ body) => {
    const box = view.box();
    const drawn = containOf(box, box.natural);
    return toScreen(onDesk(drawn, body, inner()), desk);
  };

  /**
   * Show the picture and find its window; a window that just took it takes its size. Resolves whether
   * the page goes on: a refusal that no retry mends ends it.
   */
  const load = async (/** @type {boolean} */ took) => {
    view.show(picture, undefined);
    try {
      const windows = await list();
      await follow(windows);
      if (took && window) await takeSize(windows, window).catch(() => {});
      return true;
    } catch (error) {
      return !fail(error);
    }
  };

  /** Put the real window over the picture; false when it takes another size than the picture's. */
  const place = async (
    /** @type {MacWindow} */ target,
    /** @type {import("./windows.js").Frame} */ frame,
  ) => {
    const act = { window: target.id, scope: CONTROL };
    if (!target.onScreen) await call("computer.windows.act", { ...act, act: "restore" }, CONTROL);
    let sized = true;
    try {
      await call("computer.windows.act", { ...act, act: "frame", frame }, CONTROL);
    } catch (error) {
      if (codeOf(error) === "permission_denied") throw error;
      sized = false;
    }
    await call("computer.windows.act", { ...act, act: "raise" }, CONTROL);
    return sized;
  };

  /** The press: the real window where the picture is, its size, in front of the desk. */
  const lift = async () => {
    const app = picture.app;
    const gone = () =>
      view.status({ text: t("lift.gone", { app }), tone: /** @type {const} */ ("warning") });
    const retry = () => void lift();
    try {
      const body = await ctx.commands.run(BODY, { window: ctx.instance, sight: true });
      const windows = await list();
      await follow(windows);
      const desk = deskWindowOf(windows);
      if (!window) return gone();
      if (!desk) return view.status({ title: t("lift.failed", { app }), retry });
      const sized = await place(window, await frameOn(desk, body));
      view.status(t(sized ? "lift.done" : "lift.unsized", { app }));
    } catch (error) {
      if (codeOf(error) === "not_found") gone();
      else view.status({ ...caught(error, t("lift.failed", { app })), retry });
    } finally {
      listedAt = Number.NEGATIVE_INFINITY;
    }
  };

  return {
    load,
    start,
    stop,
    lift,
    /** What the page shows now, for the view after the language changes. */
    picture: () => picture,
    window: () => window,
  };
}

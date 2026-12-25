// The app and its page on the desk's context.
import { mountActions } from "./actions.js";
import { createTraffic } from "./app.js";
import { createBaseline } from "./baseline.js";
import { createDownload } from "./download.js";
import { placeOf } from "./journal-lines.js";
import { createNotices } from "./notices.js";
import { EMPTY, parseOutline } from "./outline.js";
import { mountPage } from "./page.js";
import { mountNotices } from "./page-notices.js";
import { mountPlaces } from "./page-places.js";
import { createPlaces } from "./places.js";
import { createPlaceFiles } from "./places-files.js";
import { pageOf } from "./sampler.js";
import { mountStage } from "./stage.js";
import { createMarked } from "./usual.js";
import { createWatch } from "./watch.js";
import { createWords } from "./words.js";

/** The command a person runs; the others only answer, and show no window. */
const CLEAR = "endue.traffic.clear";
const SHOW = "endue.traffic.show";

/**
 * What the window is made with. `outline` is the text of assets/outline.txt, or its promise; `graphics`
 * what it may draw with; `frame` asks for the next frame; `reduced` is whether motion is reduced.
 * @typedef {{ doc: Document, clock: import("./sampler.js").Clock, platform: string | undefined,
 *   watching?: () => boolean, outline?: string | Promise<string>,
 *   graphics?: import("./draw.js").Graphics, frame?: (draw: () => void) => unknown,
 *   reduced?: () => boolean }} Host
 */

/** @param {any} ctx the SDK's context @param {Host} host */
export function startTraffic(ctx, host) {
  const { doc } = host;
  const say = createWords(ctx.messages);
  const page = pageOf(doc);
  /** @type {import("./watch.js").Watch | undefined} */
  let watch;
  const app = createTraffic(ctx, {
    ...{ ...host, page, say },
    watching: () => (host.watching?.() ?? false) || (watch?.watching() ?? false),
    judged: (one) => watch?.judged(one) ?? { learning: false },
  });
  const log = (/** @type {string} */ level, /** @type {string} */ message, fields = {}) =>
    void Promise.resolve(ctx.log.write(level, message, fields)).catch(() => {});
  const places = createPlaces({ language: ctx.messages.language, log });
  const files = createPlaceFiles({ bridge: ctx.bridge, places, log });
  const download = createDownload({
    ...{ bridge: ctx.bridge, clock: host.clock, accept: files.accept },
    reason: () => say.t("review.reason"),
  });
  const baseline = createBaseline({
    bridge: ctx.bridge,
    clock: host.clock,
    days: () => watch?.days() ?? 14,
  });
  const marked = createMarked(ctx.bridge);
  const notices = createNotices({
    ...{ bridge: ctx.bridge, say },
    addresses: () => watch?.addresses() ?? false,
    days: () => watch?.days() ?? 14,
    minutes: () => watch?.rules().largeUpload.minutes ?? 5,
  });
  /** The place files kept are read: before then every address would be unplaced. */
  let placed = () => {};
  const read = new Promise((done) => {
    placed = () => done(undefined);
  });
  watch = createWatch({ ctx, app, places, baseline, marked, notices, read, clock: host.clock });
  const shown = mountPage({ doc, app, say });
  const placesPage = mountPlaces({ doc, say, files, download, clock: host.clock });
  let outline = EMPTY;
  const stage = mountStage({
    ...{ ctx, doc, app, places, files, say, page, outline: () => outline },
    learning: (owner) => (watch?.notices() ?? false) && (watch?.learning(owner) ?? false),
    host: {
      clock: host.clock,
      graphics: host.graphics ?? { context: () => null },
      frame: host.frame ?? ((draw) => host.clock.setTimeout(draw, 16)),
      reduced: host.reduced ?? (() => false),
    },
  });
  const actions = mountActions({
    ...{ ctx, doc, view: stage.view, rows: stage.rows, say, marked, clock: host.clock },
    setOf: watch.setOf,
  });
  const noticesPage = mountNotices({ ctx, doc, say, watch, marked, places });
  // The desk's click on one of Traffic's notices: the window, at that destination.
  ctx.commands.on("desk.notify.open", (/** @type {any} */ args) => {
    const about = notices.opened(args?.notificationId);
    if (about) return stage.openAt(placeOf(about.owner, about.address));
  });
  const drawn = (/** @type {string} */ text) => {
    outline = parseOutline(text);
    stage.restyle();
  };
  if (typeof host.outline === "string") drawn(host.outline);
  else void host.outline?.then(drawn, () => {});
  for (const id of app.commands)
    ctx.commands.on(id, (/** @type {any} */ args) => {
      if (id === CLEAR) ctx.surface.show();
      return app.run(id, args);
    });
  ctx.commands.on(SHOW, (/** @type {any} */ args) => stage.show(args));
  // Out of sight the page may be unloaded at any time.
  page.onChange(() => {
    if (page.hidden()) void watch.flush();
  });
  ctx.surface.onUnload(async () => {
    await Promise.all([app.save(), watch.flush()]);
  });
  const off = ctx.messages.onChange(() => {
    places.restyle();
    shown.restyle();
    placesPage.restyle();
    stage.restyle();
    actions.restyle();
    noticesPage.restyle();
  });
  stage.restyle();
  app.start();
  void files.load().then(placed, placed);
  return {
    ...{ app, places, files, download, stage, watch, marked, baseline },
    close() {
      off?.();
      app.close();
      stage.close();
    },
  };
}

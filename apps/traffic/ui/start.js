// The app and its page on the desk's context.
import { createTraffic } from "./app.js";
import { createDownload } from "./download.js";
import { EMPTY, parseOutline } from "./outline.js";
import { mountPage } from "./page.js";
import { mountPlaces } from "./page-places.js";
import { createPlaces } from "./places.js";
import { createPlaceFiles } from "./places-files.js";
import { pageOf } from "./sampler.js";
import { mountStage } from "./stage.js";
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
  const app = createTraffic(ctx, { ...host, page, say });
  const log = (/** @type {string} */ level, /** @type {string} */ message, fields = {}) =>
    void Promise.resolve(ctx.log.write(level, message, fields)).catch(() => {});
  const places = createPlaces({ language: ctx.messages.language, log });
  const files = createPlaceFiles({ bridge: ctx.bridge, places, log });
  const download = createDownload({
    ...{ bridge: ctx.bridge, clock: host.clock, accept: files.accept },
    reason: () => say.t("review.reason"),
  });
  const shown = mountPage({ doc, app, say });
  const placesPage = mountPlaces({ doc, say, files, download, clock: host.clock });
  let outline = EMPTY;
  const stage = mountStage({
    ...{ ctx, doc, app, places, files, say, page, outline: () => outline },
    host: {
      clock: host.clock,
      graphics: host.graphics ?? { context: () => null },
      frame: host.frame ?? ((draw) => host.clock.setTimeout(draw, 16)),
      reduced: host.reduced ?? (() => false),
    },
  });
  const read = (/** @type {string} */ text) => {
    outline = parseOutline(text);
    stage.restyle();
  };
  if (typeof host.outline === "string") read(host.outline);
  else void host.outline?.then(read, () => {});
  for (const id of app.commands)
    ctx.commands.on(id, (/** @type {any} */ args) => {
      if (id === CLEAR) ctx.surface.show();
      return app.run(id, args);
    });
  ctx.commands.on(SHOW, (/** @type {any} */ args) => stage.show(args));
  ctx.surface.onUnload(async () => {
    await app.save();
  });
  const off = ctx.messages.onChange(() => {
    places.restyle();
    shown.restyle();
    placesPage.restyle();
    stage.restyle();
  });
  stage.restyle();
  app.start();
  void files.load();
  return {
    ...{ app, places, files, download, stage },
    close() {
      off?.();
      app.close();
      stage.close();
    },
  };
}

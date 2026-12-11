// The app and its page on the desk's context.
import { createTraffic } from "./app.js";
import { createDownload } from "./download.js";
import { mountPage } from "./page.js";
import { mountPlaces } from "./page-places.js";
import { createPlaces } from "./places.js";
import { createPlaceFiles } from "./places-files.js";
import { pageOf } from "./sampler.js";
import { createWords } from "./words.js";

/** The command a person runs; the others only answer, and show no window. */
const CLEAR = "endue.traffic.clear";

/**
 * @param {any} ctx the SDK's context
 * @param {{ doc: Document, clock: import("./sampler.js").Clock, platform: string | undefined,
 *   watching?: () => boolean }} host
 */
export function startTraffic(ctx, host) {
  const { doc } = host;
  const say = createWords(ctx.messages);
  const app = createTraffic(ctx, { ...host, page: pageOf(doc), say });
  const log = (/** @type {string} */ level, /** @type {string} */ message, fields = {}) =>
    void Promise.resolve(ctx.log.write(level, message, fields)).catch(() => {});
  const places = createPlaces({ language: ctx.messages.language, log });
  const files = createPlaceFiles({ bridge: ctx.bridge, places, log });
  const download = createDownload({
    ...{ bridge: ctx.bridge, clock: host.clock, accept: files.accept },
    reason: () => say.t("review.reason"),
  });
  const page = mountPage({ doc, app, say, places });
  const placesPage = mountPlaces({ doc, say, files, download, clock: host.clock });
  for (const id of app.commands)
    ctx.commands.on(id, (/** @type {any} */ args) => {
      if (id === CLEAR) ctx.surface.show();
      return app.run(id, args);
    });
  ctx.surface.onUnload(async () => {
    await app.save();
  });
  const off = ctx.messages.onChange(() => {
    places.restyle();
    page.restyle();
    placesPage.restyle();
  });
  app.start();
  void files.load();
  return {
    ...{ app, places, files, download },
    close() {
      off?.();
      app.close();
    },
  };
}

// The app and its page on the desk's context.
import { createTraffic } from "./app.js";
import { mountPage } from "./page.js";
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
  const page = mountPage({ doc, app, say });
  for (const id of app.commands)
    ctx.commands.on(id, (/** @type {any} */ args) => {
      if (id === CLEAR) ctx.surface.show();
      return app.run(id, args);
    });
  ctx.surface.onUnload(async () => {
    await app.save();
  });
  const off = ctx.messages.onChange(page.restyle);
  app.start();
  return {
    app,
    close() {
      off?.();
      app.close();
    },
  };
}

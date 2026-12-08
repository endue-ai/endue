// The app and its page on the desk's context.
import { createPorts } from "./app.js";
import { mountPage } from "./page.js";
import { pageOf } from "./sampler.js";
import { createWords } from "./words.js";

/** The commands that only answer: they show no window. */
const READS = new Set(["endue.ports.list", "endue.ports.who", "endue.ports.free"]);

/**
 * @param {any} ctx the SDK's context
 * @param {{
 *   doc: Document,
 *   clock: import("./sampler.js").Clock,
 *   frames: import("./motion.js").Frames,
 *   context: (canvas: HTMLCanvasElement) => any,
 *   platform: string | undefined,
 * }} host
 */
export function startPorts(ctx, host) {
  const { doc } = host;
  const say = createWords(ctx.messages);
  const app = createPorts(ctx, { ...host, page: pageOf(doc), say });
  const page = mountPage({ ...host, app, say, kept: ctx.surface.restored });
  for (const id of app.commands)
    ctx.commands.on(id, (/** @type {any} */ args) => {
      if (!READS.has(id)) ctx.surface.show();
      return app.run(id, args);
    });
  ctx.surface.onUnload(page.keep);
  const offs = [ctx.messages.onChange(page.restyle), ctx.theme.on(page.restyle)];
  app.start();
  return {
    app,
    radar: page.radar,
    close() {
      for (const off of offs) off?.();
      page.close();
      app.close();
    },
  };
}

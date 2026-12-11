// The app and its page on the desk's context.
import { createPorts } from "./app.js";
import { mountPage } from "./page.js";
import { pageOf } from "./sampler.js";
import { createWords } from "./words.js";

/** The commands that show no window: those that only answer, and a stop, whose review shows it. */
const QUIET = new Set([
  ...["endue.ports.list", "endue.ports.who", "endue.ports.free", "endue.ports.stop"],
  ...["endue.ports.wait", "endue.ports.left"],
]);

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
  const show = () => ctx.surface.show();
  const app = createPorts(ctx, { ...host, page: pageOf(doc), say, show });
  const page = mountPage({ ...host, app, say, kept: ctx.surface.restored });
  for (const id of app.commands)
    ctx.commands.on(id, (/** @type {any} */ args, /** @type {any} */ from) => {
      if (!QUIET.has(id)) show();
      return app.run(id, args, from);
    });
  // The desk's open of one of the watches' notices (ADR 0113): the window, narrowed to what it told.
  ctx.commands.on("desk.notify.open", (/** @type {any} */ args) =>
    app.watching.notices.open(args?.notificationId),
  );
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

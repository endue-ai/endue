// Inside, the rail's fourth section: the model shown as a structure (ui/inside/). It reads its scene
// the first time it comes in front, and draws again what changed while another section was in front.
import { createInside } from "./inside/view.js";

/** @typedef {import("./app.js").App & { live?: import("./live/live.js").Live }} App */

/** @param {App} app @param {import("./inside/view.js").Options} [options] */
export function insideView(app, options) {
  const inside = createInside(app, options);
  let opened = false;
  const show = () => {
    if (app.S.get().view !== "inside") return;
    if (!opened) {
      opened = true;
      void inside.open();
    } else inside.shown();
  };
  app.S.on(["view"], () => queueMicrotask(show));
  queueMicrotask(show);
  return { el: inside.el, inside };
}

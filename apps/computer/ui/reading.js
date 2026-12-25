// The tools that tell her words alone (ADR 0898): those the computer itself recognises on the screen,
// each with its place, and the text of a page, whichever browser or app shows it. They only read.
import { aiming } from "./where.js";

/** @typedef {import("./looking.js").Args} Args */
/** @typedef {import("./looking.js").Desk} Desk */
/** @typedef {import("./views.js").Invocation} Invocation */
/** @typedef {import("./pictures.js").Rect} Rect */

/** The most lines a reading of the screen tells. */
const LINES = 200;

const within = (/** @type {Rect} */ part, /** @type {Rect} */ all) =>
  part.x >= all.x - 1 &&
  part.y >= all.y - 1 &&
  part.x + part.width <= all.x + all.width + 1 &&
  part.y + part.height <= all.y + all.height + 1;

/** @param {Desk} desk */
export function readingTools(desk) {
  const { tell, view, named } = desk;
  const aimed = aiming(desk);

  return {
    async read(/** @type {Args} */ args, /** @type {Invocation} */ invocation) {
      const { pictures } = view(invocation);
      const asked = args.width !== undefined || args.height !== undefined;
      const part = asked ? await pictures.part(args) : undefined;
      const target = part ? { region: part } : (await aimed(args)).where.target;
      const text = await tell(invocation)("computer.screen.text", target ? { target } : {});
      const { bounds } = await pictures.pictured(undefined);
      // Lines off the newest picture get a picture of their own to be placed on, which she may name.
      const own = within(text.bounds, bounds)
        ? {}
        : { screen: { picture: pictures.add({ bounds: text.bounds, ...(target && { target }) }) } };
      const place = await pictures.places();
      return {
        lines: text.lines.slice(0, LINES).map((/** @type {any} */ line) => {
          const at = place(line.frame);
          return { text: line.text, ...(at ? { at } : {}) };
        }),
        truncated: text.truncated || text.lines.length > LINES,
        ...(text.hidden ? { hidden: text.hidden } : {}),
        ...own,
      };
    },

    async page(/** @type {Args} */ args, /** @type {Invocation} */ invocation) {
      const app = args.app === undefined ? undefined : await named(args.app);
      const root = app ? { root: { pid: app.pid, path: [] } } : {};
      const page = await tell(invocation)("computer.page", root).catch((error) => {
        if (error?.code !== "not_found") throw error;
        const shown = app ? app.name : "The app in front";
        throw new Error(
          `${shown} shows no page in its window. See it with endue.computer.look, or read the words on it with endue.computer.read.`,
        );
      });
      return {
        ...(page.app
          ? { app: { name: page.app.name, bundleId: page.app.bundleId, pid: page.pid } }
          : {}),
        ...(page.title ? { title: page.title } : {}),
        ...(page.url ? { url: page.url } : {}),
        text: page.text,
        cut: page.cut,
        ...(page.text
          ? {}
          : { note: "The page tells no words. Read them off the screen: endue.computer.read." }),
      };
    },
  };
}

// Working behind the person (ADR 0824): she fills a field by its element, without the keyboard or
// the pointer, in a window behind the one the person works in, and the undo puts its text back;
// she looks at an app that is not in front through a picture of its own window, which the window
// in front does not hide; and a click that brought an app forward over the person's says which app
// to give the front back to.
import { nameOf, shownIn } from "./focus.js";
import { refOf } from "./outline.js";

/** @typedef {(method: string, params: Record<string, unknown>, invocation: any) => Promise<any>} Act */
/** @typedef {(method: string, params?: Record<string, unknown>) => Promise<any>} See */

/** A picture of one window an agent reads: at most this many pixels. */
const SHOT = { maxWidth: 1280, maxHeight: 800 };

/** What she is told of an app behind the person's. */
export const BEHIND_HINT =
  "This app is behind the person's, who keeps working in front: work in it by element (click with element, fill), never by points or keys, which would take their mouse and keyboard.";

/**
 * The front window of app `pid`, as computer.windows lists them front to back.
 * @param {See} see
 * @param {number} pid
 */
export async function frontWindowOf(see, pid) {
  const { windows } = await see("computer.windows", {});
  return windows.find(
    (/** @type {any} */ w) => w.pid === pid && w.layer === 0 && w.onScreen !== false,
  );
}

/**
 * The screenshot `look` takes: the main display, or the app's own window when the app is not in
 * front, which a picture of the screen would show covered.
 * @param {See} see
 * @param {any} found the app named, as computer.apps.list gives it
 */
export async function lookShot(see, found) {
  if (!found || found.active) return { shot: await see("computer.screenshot", SHOT) };
  const window = await frontWindowOf(see, found.pid);
  if (!window) return { shot: await see("computer.screenshot", SHOT), behind: true };
  const shot = await see("computer.screenshot", { target: { window: window.id }, ...SHOT });
  return { shot, behind: true, window: window.id };
}

/**
 * @param {Act} act
 * @param {See} see
 * @param {(result: any) => Record<string, unknown>} done
 */
export function behindTools(act, see, done) {
  /** The text an element holds now, read before it is filled. */
  const textOf = async (/** @type {any} */ element) => {
    try {
      const tree = await see("computer.ax.tree", { root: element, depth: 0, nodes: 1 });
      const value = tree.nodes?.[0]?.value;
      return typeof value === "string" ? value : "";
    } catch {
      return "";
    }
  };

  return {
    async fill(/** @type {Record<string, any>} */ args, /** @type {any} */ invocation) {
      const element = refOf(args.element);
      const text = String(args.text ?? "");
      const before = await textOf(element);
      const result = await act("computer.ax.set", { element, value: text }, invocation);
      const after = typeof result.element?.value === "string" ? result.element.value : text;
      const frame = result.element?.frame;
      const shown = { frames: frame ? [frame] : [], pid: element.pid, kind: "write" };
      const answer = { ...done(result), before, after };
      return shownIn(see, answer, { ...shown, gist: nameOf(result.element) });
    },
    /** The undo of fill: its element takes back the text it held before. */
    async unfill(/** @type {Record<string, any>} */ args) {
      const element = refOf(args.args?.element);
      const before = String(args.result?.before ?? "");
      return done(await act("computer.ax.set", { element, value: before }, undefined));
    },
  };
}

/**
 * A click at a point reached `reached`, an app that was not in front (`front`): the person's app is
 * covered now, and she is told to give it the front back when her steps there are done.
 * @param {any} front the app in front before the click
 * @param {any} reached the app the click reached
 */
export function gaveFront(front, reached) {
  if (!front || !reached || reached.pid === front.pid) return {};
  return {
    personApp: { name: front.name, bundleId: front.bundleId, pid: front.pid },
    hint: `You brought ${reached.name} forward over ${front.name}, where the person works. When your steps in ${reached.name} are done, switch back to ${front.name}.`,
  };
}

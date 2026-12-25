// Working behind the person (ADR 0830): she fills a field by its element, without the keyboard or
// the pointer, in a window behind the one the person works in, and the undo puts its text back;
// and a click that brought an app forward over the person's says which app to give the front back
// to.
import { done } from "./done.js";
import { shownIn } from "./focus.js";
import { nameOf, refOf } from "./outline.js";

/** @typedef {import("./acting.js").Act} Act */
/** @typedef {import("./looking.js").Desk} Desk */
/** @typedef {import("./looking.js").Args} Args */
/** @typedef {import("./views.js").Invocation} Invocation */

/** What she is told of an app behind the person's. */
export const BEHIND_HINT =
  "This app is behind the person's, who keeps working in front: work in it by element or number (click, control, fill) and by scroll, never by a click at a place or by keys, which bring it forward over theirs.";

/**
 * @param {Act} act
 * @param {Pick<Desk, "see" | "view">} desk
 */
export function behindTools(act, { see, view }) {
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
    async fill(/** @type {Args} */ args, /** @type {Invocation} */ invocation) {
      const element = view(invocation).seen.ref(args);
      const text = String(args.text ?? "");
      const before = await textOf(element);
      const result = await act("computer.ax.set", { element, value: text }, invocation);
      const after = typeof result.element?.value === "string" ? result.element.value : text;
      const frame = result.element?.frame;
      const shown = { frames: frame ? [frame] : [], pid: element.pid };
      // The field as it was named, for the undo: a number is only good for one picture.
      const { pid, path, role } = element;
      const answer = { ...done(result), field: { pid, path, role }, before, after };
      return shownIn(see, answer, { ...shown, kind: "write", gist: nameOf(result.element) });
    },
    /** The undo of fill: its element takes back the text it held before. */
    async unfill(/** @type {Args} */ args) {
      const element = refOf(args.result?.field ?? args.args?.element);
      const before = String(args.result?.before ?? "");
      return done(await act("computer.ax.set", { element, value: before }, undefined));
    },
  };
}

/**
 * A click at a place reached `reached`, an app that was not in front (`front`): the person's app is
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

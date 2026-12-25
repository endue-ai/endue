// What a look lists (ADR 0973): one line for each thing the app tells of its window, and whether that is
// enough to act on without a picture. A line is the number she presses it by, its role, what it is in,
// its place and, last, what it is called: nothing a page names its button can pass for the rest.
import { labelOf, nameOf, stateOf } from "./outline.js";
import { centre, holds } from "./pictures.js";
import { shared } from "./where.js";

/** @typedef {import("./pictures.js").Rect} Rect */

/** The least share of the controls that has to have a name: a row of bare icons is not one to choose from. */
const NAMED = 2 / 3;
/** The share of the window a thing the list says nothing of may cover: a drawing, a photo, a page not
 *  read to its end. */
const BLANK = 1 / 4;

const keyOf = (/** @type {number[]} */ path) => path.join("/");
const roleOf = (/** @type {any} */ e) => e.role.replace(/^AX/, "");
const oneLine = (/** @type {string} */ text) => text.replace(/\s+/g, " ").trim();
const areaOf = (/** @type {Rect} */ r) => r.width * r.height;

/** The things something in the list is inside of, by their paths. @param {any[]} elements */
const holders = (elements) => new Set(elements.map((e) => keyOf(e.path.slice(0, -1))));

/** What an element is in, a word or two each; a name of its own comes after. @param {any} e */
function states(e) {
  const { value, hint, checked, selected, expanded, filled, empty, disabled, focused } = stateOf(
    e,
    labelOf(e),
  );
  const words = [
    checked &&
      (checked === "mixed" ? "partly checked" : checked === "on" ? "checked" : "unchecked"),
    selected && "selected",
    expanded === undefined ? undefined : expanded ? "open" : "closed",
    empty && "empty",
    filled && `filled ${filled}`,
    disabled && "disabled",
    focused && "focused",
  ].filter(Boolean);
  const said = [value && `value ${value}`, hint && `hint ${hint}`].filter(Boolean);
  return { words, said };
}

/**
 * The window's things, a line each. What has no name, no state and nothing unread in it is left out, and
 * so are the words inside a control that is called by them.
 * @param {any[]} elements
 * @param {(frame: any) => { x: number, y: number } | undefined} place
 * @param {Map<string, number>} [numbers]
 */
export function lines(elements, place, numbers) {
  const holding = holders(elements);
  /** What each control is called, by its path. @type {Map<string, string>} */
  const called = new Map();
  const repeats = (/** @type {number[]} */ path, /** @type {string} */ label) =>
    path.some((_, i) => called.get(keyOf(path.slice(0, i))) === label);
  /** @type {string[]} */
  const told = [];
  for (const e of elements) {
    const key = keyOf(e.path);
    const [n, at, name] = [numbers?.get(key), place(e.frame), labelOf(e)];
    const label = name && oneLine(name);
    if (n && label) called.set(key, label);
    const { words, said } = states(e);
    const unread = e.childCount && !holding.has(key) ? `${e.childCount} inside` : undefined;
    if (!n && !unread && !said.length && !words.length && !label) continue;
    if (!n && label && !words.length && repeats(e.path, label)) continue;
    const where = at ? `@${at.x},${at.y}` : n ? "offscreen" : undefined;
    const head = [n, roleOf(e), ...words, unread, where].filter(Boolean).join(" ");
    const named = [label, ...said.map(oneLine)].filter(Boolean).join(" · ");
    told.push(named ? `${head}: ${named}` : head);
  }
  return told;
}

/**
 * Whether the list alone would leave her guessing, so that a picture has to come with it: nothing to
 * press there by its name, too many controls without one, or a large part of the window it says
 * nothing of.
 * @param {any[]} elements
 * @param {Rect | undefined} area what of the screen the window takes
 */
export function tooLittle(elements, area) {
  if (!area || !areaOf(area)) return true;
  const controls = elements.filter((e) => e.number && e.frame && holds(area, centre(e.frame)));
  const named = controls.filter((e) => labelOf(e)).length;
  if (!named || named < controls.length * NAMED) return true;
  const holding = holders(elements);
  const blank = (/** @type {any} */ e) =>
    !holding.has(keyOf(e.path)) &&
    !e.field &&
    (/image|canvas/i.test(e.role) || !(e.number && nameOf(e))) &&
    !/statictext|heading/i.test(e.role);
  return elements.some(
    (e) => e.frame && blank(e) && areaOf(shared(e.frame, area)) >= areaOf(area) * BLANK,
  );
}

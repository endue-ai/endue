// What a number of the last look stands for once steps went by (ADR 0976). A number means the thing it was
// given to: a step before may have put another in its place, as deleting a row does, so it is told by its
// name, and by the words round it where others had that name too.
import { apart, thingsIn } from "./called.js";

/** @typedef {import("./called.js").Thing} Thing */
/** @typedef {import("./seen.js").Seen} Seen */
/**
 * @typedef {{ pid: number, thing: Thing, alone: boolean, by?: string }} Was what a number stood for:
 *   whether it `alone` had its role and its name, else the words that told it apart
 */

/** How far a thing may have moved and still be where it was, in points. */
const NEAR = 2;

/** Whether two tellings are of one thing that stayed where it was. */
const stayed = (/** @type {any} */ a, /** @type {any} */ b) =>
  String(a.path) === String(b.path) &&
  Math.abs(a.frame.x - b.frame.x) <= NEAR &&
  Math.abs(a.frame.y - b.frame.y) <= NEAR;

const alikeOf = (/** @type {Thing[]} */ things, /** @type {Thing} */ { e, label }) =>
  things.filter((other) => other.e.role === e.role && other.label === label);

/**
 * What number `n` stood for in the last look.
 * @param {Seen} seen
 * @param {unknown} n
 * @returns {Was}
 */
export function wasOf(seen, n) {
  const { pid, path } = seen.ref({ n });
  const { elements } = seen.last();
  const things = thingsIn(elements);
  const thing = things.find(({ e }) => String(e.path) === String(path));
  if (!thing) throw new Error(`${n} is of an older look. Look again.`);
  const alike = alikeOf(things, thing);
  const alone = alike.length === 1 && thing.label !== "";
  return { pid, thing, alone, ...(alone ? {} : { by: apart(thing, alike, elements) }) };
}

/**
 * Which of `things` it is now; several where nothing tells which it was.
 * @param {Was} was
 * @param {Thing[]} things
 * @param {any[]} nodes
 * @param {boolean} moved whether a step may have moved things about since
 */
export function standsNow(was, things, nodes, moved) {
  const alike = alikeOf(things, was.thing);
  const near = was.by ? alike.filter((one) => apart(one, alike, nodes) === was.by) : alike;
  const there = moved ? undefined : near.find(({ e }) => stayed(e, was.thing.e));
  if (there) return [there];
  // The only one left of several need not be the one that was meant.
  return was.by || was.alone || near.length > 1 ? near : [];
}

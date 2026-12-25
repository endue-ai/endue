// Requests that come together are asked on one sheet (ADR 0998): a caller's plain requests that wait
// at the same time, each a row with what it is for and a switch, under one answer. A request that
// needs weighing of its own is never among them: a broad one (a shell, the home folder), an app's
// review, one that offers its parent folder, an agent's (its writes say what they do), or the two a
// database connection reviews as one. A sheet's rows are fixed once it has stood for a moment: what
// comes later waits for the next card, so nothing joins under the person's hand. No DOM, no bridge.
import { broadWarning, isAgent } from "./describe.js";

/**
 * @typedef {import("@endue-ai/bridge").PermPromptData} Prompt
 * @typedef {import("./words.js").Say} Say
 */

/** The most rows a sheet holds: the rest wait for the next one. */
export const MOST = 6;
/**
 * How long after a card shows a request that comes may still join it, in ms. Requests a caller
 * makes at one moment reach this page some 0.7 s apart on a desk whose prompt was asleep (measured:
 * the first wakes the page, the rest come once it is up), so the moment is two seconds. One that
 * joins holds every press back for a while (arming.js), so nothing is allowed unseen.
 */
export const JOIN_MS = 2000;
/** A database setup's two prompts are one card of their own (connection-review.js). */
const REVIEWED = /^\[database-connect:/;

/**
 * Whether `prompt` may stand on a sheet with others.
 * @param {Prompt} prompt
 * @param {Say} t
 */
export function shares(prompt, t) {
  return (
    !prompt.review &&
    !prompt.parent &&
    !isAgent(prompt.caller) &&
    !REVIEWED.test(prompt.reason ?? "") &&
    broadWarning(prompt.permission, t) === null
  );
}

/**
 * The requests asked together with `front`, itself first: the same caller's that may share a sheet,
 * in the order they came, `MOST` at most. Fewer than two is no sheet: [].
 * @param {Prompt} front
 * @param {Prompt[]} prompts every prompt that waits, `front` among them or not
 * @param {Say} t
 * @returns {Prompt[]}
 */
export function together(front, prompts, t) {
  if (!shares(front, t)) return [];
  const rest = prompts.filter(
    (p) => p.promptId !== front.promptId && p.caller === front.caller && shares(p, t),
  );
  const all = [front, ...rest].slice(0, MOST);
  return all.length > 1 ? all : [];
}

/**
 * The sheet on screen: which requests it holds and which of its rows the person switched off.
 * @param {() => number} now a clock in ms
 */
export function createSheet(now) {
  /** The rows' prompt ids, the front card's first. @type {string[]} */
  let ids = [];
  /** When the front card first showed. */
  let since = 0;
  /** The rows switched off. @type {Set<string>} */
  const off = new Set();

  return {
    /**
     * The requests on the sheet for `front`, [] when it is a card of its own. A new front card
     * takes what waits with it; the same one takes what came within `JOIN_MS` of its showing, and
     * lets go of what was answered elsewhere.
     * @param {Prompt} front
     * @param {Prompt[]} prompts
     * @param {Say} t
     * @returns {Prompt[]}
     */
    rows(front, prompts, t) {
      const waiting = new Map(prompts.map((p) => [p.promptId, p]));
      if (ids[0] !== front.promptId) {
        since = now();
        off.clear();
        ids = [front.promptId];
      }
      const may = together(front, prompts, t).map((p) => p.promptId);
      const joining = now() - since < JOIN_MS;
      // What left the queue leaves the sheet; what may no longer share (the apps were named anew
      // and it is an agent's after all) leaves it too.
      ids = ids.filter((id) => id === front.promptId || (waiting.has(id) && may.includes(id)));
      if (joining) for (const id of may) if (!ids.includes(id) && ids.length < MOST) ids.push(id);
      for (const id of off) if (!ids.includes(id)) off.delete(id);
      if (ids.length < 2) return [];
      return ids.flatMap((id) => waiting.get(id) ?? (id === front.promptId ? [front] : []));
    },
    /** Switch a row on or off. Returns whether it was a row of the sheet. */
    toggle(/** @type {string} */ promptId, /** @type {boolean} */ on) {
      if (!ids.includes(promptId)) return false;
      if (on) off.delete(promptId);
      else off.add(promptId);
      return true;
    },
    /** Whether a row is on: every row is until the person turns it. */
    on: (/** @type {string} */ promptId) => !off.has(promptId),
  };
}

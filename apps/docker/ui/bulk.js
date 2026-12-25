// One action on many objects (DOCK-19): one docker call per object, a few at a time, every failure
// kept with docker's own words instead of stopping the rest, and one sentence for all of it.

import { errorText } from "./errors.js";
import { t } from "./words.js";

/**
 * `message` is docker's or the app's English; `text` is the same in the desk's language, there when
 * it differs (a failure the app words itself).
 * @template T
 * @typedef {{ done: T[], failed: Array<{ item: T, message: string, text?: string }> }} Outcome
 */

/** How many docker calls a bulk action runs at once. */
export const CONCURRENCY = 4;

/**
 * Run `fn` on every item, `concurrency` at a time, in the items' order.
 * @template T
 * @param {T[]} items
 * @param {(item: T) => Promise<unknown>} fn
 * @param {number} [concurrency]
 * @returns {Promise<Outcome<T>>}
 */
export async function runEach(items, fn, concurrency = CONCURRENCY) {
  /** @type {Array<{ ok: true } | { ok: false, message: string, text?: string } | undefined>} */
  const results = new Array(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const at = next++;
      try {
        await fn(/** @type {T} */ (items[at]));
        results[at] = { ok: true };
      } catch (error) {
        if (/** @type {{ cancelled?: boolean }} */ (error)?.cancelled) throw error;
        const message = error instanceof Error ? error.message : String(error);
        const text = errorText(error);
        results[at] = text === message ? { ok: false, message } : { ok: false, message, text };
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, worker));
  /** @type {Outcome<T>} */
  const outcome = { done: [], failed: [] };
  results.forEach((result, at) => {
    const item = /** @type {T} */ (items[at]);
    if (result?.ok) outcome.done.push(item);
    else
      outcome.failed.push({
        item,
        message: result?.message ?? "It did not run.",
        ...(result && "text" in result && result.text ? { text: result.text } : {}),
      });
  });
  return outcome;
}

const plural = (/** @type {number} */ n, /** @type {string} */ noun) =>
  `${n} ${noun}${n === 1 ? "" : "s"}`;

/**
 * "Stopped 3 containers." or "Stopped 2 of 3 containers. scratch: No such container."
 * @param {{ past: string, verb: string }} words As `Stopped` and `stop`.
 * @param {string} noun One of what was acted on, as `container`.
 * @param {number} done
 * @param {Array<{ name: string, message: string }>} failed
 */
export function bulkSentence({ past, verb }, noun, done, failed) {
  const total = done + failed.length;
  if (failed.length === 0) return `${past} ${plural(total, noun)}.`;
  const why = failed
    .slice(0, 3)
    .map((f) => `${f.name}: ${f.message.replace(/\.$/, "")}.`)
    .join(" ");
  const more = failed.length > 3 ? ` And ${failed.length - 3} more.` : "";
  if (done === 0) return `Could not ${verb} any of the ${plural(total, noun)}. ${why}${more}`;
  return `${past} ${done} of ${plural(total, noun)}. ${why}${more}`;
}

/**
 * The same for the person, in the desk's language: a sentence, or the panel of what failed and why.
 * The verb is `start`, `stop`, `restart`, `pause`, `unpause`, `kill` or `remove`, the noun
 * `container`, `image`, `volume` or `network`. `bulkSentence` is what an agent is given.
 * @param {{ verb: string }} words
 * @param {string} noun
 * @param {number} done
 * @param {Array<{ name: string, message: string, text?: string }>} failed
 * @returns {string | import("@endue-ai/ui").ErrorPanel}
 */
export function bulkSaid({ verb }, noun, done, failed) {
  const total = done + failed.length;
  const things = (/** @type {number} */ count) => t(`bulk.noun.${noun}`, { count });
  if (failed.length === 0) return t(`bulk.done.${verb}`, { things: things(total) });
  const why = failed
    .slice(0, 3)
    .map((f) => `${f.name}: ${(f.text ?? f.message).replace(/\.$/, "")}.`)
    .join(" ");
  const more = failed.length > 3 ? ` ${t("bulk.more", { count: failed.length - 3 })}` : "";
  const cause = why + more;
  return done === 0
    ? { title: t(`bulk.none.${verb}`, { things: things(total) }), cause }
    : { title: t(`bulk.some.${verb}`, { done, things: things(total) }), cause, tone: "warning" };
}

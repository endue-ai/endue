// What Inside follows of the model it shows: this window's own answers, a token at a time (their
// text, the prompt they answer and, when asked for, each step's likeliest tokens), and LM-01's live
// readings, whose token counter (llama.cpp's, which counts every caller) gives the pulses of answers
// other apps asked for, and whose context readings fill the ring.

/**
 * @typedef {import("../live/reading.js").Sample} Sample
 * @typedef {import("../chat-types.js").Candidate} Candidate
 * @typedef {{
 *   used: number,
 *   size: number | undefined,
 *   own: boolean,
 *   newest: string,
 *   prompt: string,
 *   candidates: Candidate[] | undefined,
 *   counts: boolean | undefined,
 * }} Followed `own` is an answer this window streams; `counts` whether the server counts every
 *   caller's tokens (undefined before a reading).
 */

/** An answer of this window is over after this long without a token. */
const OWN_MS = 1500;
const NEWEST = 120;

/**
 * @param {{
 *   S: import("../state.js").Store,
 *   live?: { on(fn: (sample: Sample) => void): () => void },
 *   pace: import("./pace.js").Pace,
 *   clock: { now(): number },
 *   key: () => string | undefined,
 *   size: () => number | undefined,
 *   changed: () => void,
 * }} deps `size` is the context size known without a reading.
 */
export function createFollow({ S, live, pace, clock, key, size, changed }) {
  /** @type {Followed} */
  let now = blank();
  let ownAt = Number.NEGATIVE_INFINITY;
  /** @type {number | undefined} */
  let sampledAt;
  let base = 0;
  let readSize = /** @type {number | undefined} */ (undefined);

  function blank() {
    return /** @type {Followed} */ ({
      used: 0,
      size: undefined,
      own: false,
      newest: "",
      prompt: "",
      candidates: undefined,
      counts: undefined,
    });
  }

  const offToken = S.onSignal(
    "token",
    (
      /** @type {{ key?: string, text: string, candidates?: Candidate[], prompt?: string }} */ t,
    ) => {
      if (!t.key || t.key !== key()) return;
      const at = clock.now();
      const fresh = at - ownAt > OWN_MS;
      ownAt = at;
      pace.token();
      now = {
        ...now,
        own: true,
        used: (fresh ? base : now.used) + 1,
        newest: ((fresh ? "" : now.newest) + t.text).slice(-NEWEST),
        prompt: t.prompt ?? now.prompt,
        candidates: t.candidates,
      };
      changed();
    },
  );

  const offLive = live?.on((sample) => {
    const model = sample.models.find((m) => m.key === key());
    const at = sample.at;
    const since = sampledAt === undefined ? undefined : at - sampledAt;
    sampledAt = at;
    if (!model) return;
    const { generation, context, contextSize } = model.readings;
    const counter = generation && "value" in generation && /n_decoded/.test(generation.source);
    const counts = Boolean(
      generation && "value" in generation && /llama\.cpp/.test(generation.source),
    );
    const own = clock.now() - ownAt <= OWN_MS;
    // The counter's rise over the time between samples is that many tokens, by whoever asked.
    if (counter && !own && since && since > 0) {
      const count = Math.round((Number(generation.value) * since) / 1000);
      if (count > 0) pace.counted(count, since);
    }
    if (context && "value" in context) base = Number(context.value);
    if (contextSize && "value" in contextSize) readSize = Number(contextSize.value);
    const next = {
      ...now,
      counts,
      own,
      used: own ? Math.max(now.used, base) : base,
      size: readSize,
    };
    const differs =
      next.used !== now.used ||
      next.size !== now.size ||
      next.counts !== now.counts ||
      next.own !== now.own;
    now = next;
    if (differs) changed();
  });

  return {
    /** What is followed now, the context size known without a reading in its place. @returns {Followed} */
    get() {
      const own = clock.now() - ownAt <= OWN_MS;
      return { ...now, own, size: now.size ?? size() };
    },
    /** The model shown changed: forget the last one's. */
    reset() {
      now = blank();
      ownAt = Number.NEGATIVE_INFINITY;
      sampledAt = undefined;
      base = 0;
      readSize = undefined;
      pace.end();
    },
    close() {
      offToken();
      offLive?.();
    },
  };
}

/** @typedef {ReturnType<typeof createFollow>} Follow */

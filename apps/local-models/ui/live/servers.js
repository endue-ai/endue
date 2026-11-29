// What each kind of server says of a loaded model. llama.cpp counts every request, whoever sent it:
// the speed is what its slots' counters rose by between two looks, or the averages of /metrics, which
// cover what ended since anyone last read them. Its totals are not used for speed: they are printed
// to six digits, so on a busy server their difference is wrong. Ollama says a model's memory and
// context size and nothing of other callers' answers; any other server says its models alone.
import { metricsOf, propsOf, slotsOf } from "./answers.js";
import { missing, REASONS, readingOf } from "./reading.js";

/**
 * @typedef {import("./answers.js").Answer} Answer
 * @typedef {import("./answers.js").Running} Running
 * @typedef {import("./answers.js").Slot} Slot
 * @typedef {import("./reading.js").Field} Field
 * @typedef {import("./reading.js").Reading} Reading
 * @typedef {import("./reading.js").Readings} Readings
 * @typedef {{ at: number, metric: (name: string) => Field, slots: Slot[] | null | undefined, ctx: Field }} Look
 */

/** Two looks further apart than this say nothing about the speed now. */
const APART_MS = 30_000;
const METRICS = "llama.cpp /metrics";
const SLOTS = "llama.cpp /slots";

/** One look at a llama.cpp server. @param {{ metrics?: Answer, slots?: Answer, props?: Answer }} answers @param {number} at @returns {Look} */
export const llamaLook = (answers, at) => ({
  at,
  metric: metricsOf(answers.metrics),
  slots: slotsOf(answers.slots),
  ctx: propsOf(answers.props),
});

/**
 * How fast a counter rose over every slot between two looks, a second; undefined when that cannot be
 * told: a slot or a count not seen before, or one that fell. A new task counts from its start.
 * @param {"prompt" | "decoded"} name @param {Look} look @param {Look} [before]
 */
function rate(name, look, before) {
  const ms = look.at - (before?.at ?? look.at);
  if (ms <= 0 || ms > APART_MS) return undefined;
  const now = (look.slots ?? []).filter((slot) => typeof slot[name] === "number");
  let rise = 0;
  for (const slot of now) {
    const old = before?.slots?.find((s) => s.id === slot.id);
    if (!old) return undefined;
    const from = old.task === slot.task ? old[name] : 0;
    const to = /** @type {number} */ (slot[name]);
    if (typeof from !== "number" || to < from) return undefined;
    rise += to - from;
  }
  return now.length ? (rise / ms) * 1000 : undefined;
}

/**
 * An average of /metrics. Zero means nothing ended since it was last read: the speed, when nothing is
 * being answered either, and no reading at all while something is.
 * @param {string} name @param {Look} look @returns {Reading}
 */
function average(name, look) {
  const value = look.metric(name);
  if (value === 0 && look.metric("requests_processing") !== 0) return missing(REASONS.first);
  return readingOf(value, "tokens/s", `${METRICS} ${name}`, look.at);
}

/** The slots' context use and size: the fullest slot answering, or the fullest of all at rest. @param {Look} look */
function contextOf(look) {
  const slots = look.slots ?? [];
  const busy = slots.filter((s) => s.busy);
  const among = busy.length ? busy : slots;
  const [fullest] = among
    .filter((s) => typeof s.used === "number")
    .sort((a, b) => Number(b.used) - Number(a.used));
  const seen = among.some((s) => s.busy || s.task !== undefined);
  /** @type {Field} */
  const none = look.slots === null || among.some((s) => s.used === null) ? null : undefined;
  const slot = fullest ?? among[0];
  return {
    context:
      fullest || seen || none === null || !among.length
        ? readingOf(fullest ? fullest.used : none, "tokens", `${SLOTS} n_prompt_tokens`, look.at)
        : missing(REASONS.first),
    contextSize:
      typeof slot?.ctx === "number"
        ? readingOf(slot.ctx, "tokens", `${SLOTS} n_ctx`, look.at)
        : readingOf(
            look.ctx === undefined && slot?.ctx === null ? null : look.ctx,
            "tokens",
            "llama.cpp /props n_ctx",
            look.at,
          ),
  };
}

/**
 * A llama.cpp server's readings, and whether it is answering anyone.
 * @param {Look} look @param {Look} [before] The look before it, if any.
 * @returns {{ answering: boolean, readings: Readings }}
 */
export function llamaReadings(look, before) {
  const wrote = rate("decoded", look, before);
  const read = rate("prompt", look, before);
  return {
    answering:
      Number(look.metric("requests_processing")) > 0 || (look.slots ?? []).some((s) => s.busy),
    readings: {
      generation:
        wrote === undefined
          ? average("predicted_tokens_seconds", look)
          : readingOf(wrote, "tokens/s", `${SLOTS} n_decoded`, look.at),
      prompt:
        read === undefined || look.metric("prompt_tokens_seconds")
          ? average("prompt_tokens_seconds", look)
          : readingOf(read, "tokens/s", `${SLOTS} n_prompt_tokens_processed`, look.at),
      ...contextOf(look),
      queue: readingOf(
        look.metric("requests_deferred"),
        "requests",
        `${METRICS} requests_deferred`,
        look.at,
      ),
    },
  };
}

/** What a server that gives none of these has. @param {string} [reason] @returns {Readings} */
export const openaiReadings = (reason = REASONS.server) => ({
  generation: missing(reason),
  prompt: missing(reason),
  context: missing(reason),
  contextSize: missing(reason),
  queue: missing(reason),
});

/** @param {Running | undefined} model @param {number} at @returns {Readings} */
export const ollamaReadings = (model, at) => ({
  ...openaiReadings(),
  contextSize: readingOf(model?.ctx, "tokens", "Ollama /api/ps context_length", at),
  memory: readingOf(model?.size, "bytes", "Ollama /api/ps size", at),
});

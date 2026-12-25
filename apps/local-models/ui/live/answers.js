// The servers' status answers, read into fields: llama.cpp's /metrics, /slots and /props, Ollama's
// /api/ps, and the models of any other server. Nothing here throws: a field that is not there is
// undefined, one that cannot be read (no number, a body cut short) is null, and the rest still reads.
// A slot's text and settings are never kept.
import { fieldOf } from "./reading.js";

/**
 * @typedef {import("./reading.js").Field} Field
 * @typedef {string | null | undefined} Answer A body; null when it did not come; undefined when the
 *   server has no such answer.
 * @typedef {{
 *   id: number,
 *   busy: boolean,
 *   task: number | undefined,
 *   ctx: Field,
 *   used: Field,
 *   prompt: Field,
 *   decoded: Field,
 * }} Slot
 * @typedef {{ size: Field, ctx: Field }} Running
 */

/** @param {Answer} text @returns {any} */
function parse(text) {
  try {
    return JSON.parse(text ?? "");
  } catch {
    return undefined;
  }
}

/** Every item of a list that is an object. @param {unknown} list @returns {any[]} */
const objects = (list) =>
  Array.isArray(list) ? list.filter((item) => item && typeof item === "object") : [];

/**
 * llama.cpp's /metrics by name. Only whole lines count: the last of a body cut short may hold half a
 * number, and what did not come cannot be read.
 * @param {Answer} text @returns {(name: string) => Field}
 */
export function metricsOf(text) {
  if (text === undefined) return () => undefined;
  const body = text ?? "";
  const whole = body.slice(0, body.lastIndexOf("\n") + 1);
  /** @type {Map<string, Field>} */
  const found = new Map();
  for (const line of whole.split("\n")) {
    const [, name, value] = /^llamacpp:(\w+)[ \t]+(\S+)/.exec(line) ?? [];
    if (name) found.set(name, fieldOf(Number(value)));
  }
  const cut = !whole || whole.length < body.length;
  return (name) => (found.has(name) ? found.get(name) : cut ? null : undefined);
}

/** llama.cpp's /slots. @param {Answer} text @returns {Slot[] | null | undefined} */
export function slotsOf(text) {
  if (text === undefined) return undefined;
  const list = parse(text);
  if (!Array.isArray(list)) return null;
  return objects(list).map((slot, i) => {
    const [token] = objects([slot.next_token].flat());
    return {
      id: Number.isInteger(slot.id) ? slot.id : i,
      busy: slot.is_processing === true,
      task: fieldOf(slot.id_task) ?? undefined,
      ctx: fieldOf(slot.n_ctx),
      used: fieldOf(slot.n_prompt_tokens),
      prompt: fieldOf(slot.n_prompt_tokens_processed),
      decoded: fieldOf(token?.n_decoded),
    };
  });
}

/** The context size llama.cpp's /props says. @param {Answer} text @returns {Field} */
export function propsOf(text) {
  if (text === undefined) return undefined;
  const [props] = objects([parse(text)]);
  return props ? fieldOf(props.default_generation_settings?.n_ctx) : null;
}

/** The models Ollama's /api/ps says are in memory. @param {Answer} text @returns {Map<string, Running> | undefined} */
export function ollamaOf(text) {
  const models = parse(text)?.models;
  if (!Array.isArray(models)) return undefined;
  return new Map(
    objects(models)
      .filter((m) => typeof (m.name ?? m.model) === "string")
      .map((m) => [m.name ?? m.model, { size: fieldOf(m.size), ctx: fieldOf(m.context_length) }]),
  );
}

/** The models another server says are loaded. @param {Answer} text @returns {Set<string> | undefined} */
export function openaiOf(text) {
  const models = parse(text)?.data;
  if (!Array.isArray(models)) return undefined;
  return new Set(
    objects(models)
      .filter((m) => typeof m.id === "string")
      .filter((m) => !m.status?.value || m.status.value === "loaded")
      .map((m) => m.id),
  );
}

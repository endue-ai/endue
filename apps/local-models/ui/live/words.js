// The readings in the desk's language: their names in the order they show, their units and their
// states. Memory is shown in binary units, as the computer's own is ("24 GB"), not as the sizes of
// files are.

/**
 * @typedef {{
 *   t(id: string, params?: Record<string, string | number>): string,
 *   language(): string,
 *   onChange(fn: () => void): () => void,
 * }} Messages
 */

/** The readings under their title: what a model's server says, then what the whole computer does. */
export const GROUPS = Object.freeze({
  "live.group.model": [
    "generation",
    "prompt",
    "context",
    "contextSize",
    "queue",
    "memory",
    "process",
  ],
  "live.group.computer": ["pressure", "free", "swap", "gpu", "gpuMemory", "power", "thermal"],
});

/** @type {Record<string, string>} */
const UNIT_IDS = {
  "tokens/s": "live.unit.tokensPerSecond",
  tokens: "live.unit.tokens",
  requests: "live.unit.requests",
};
const BYTES = ["B", "KB", "MB", "GB", "TB"];

export const NAMES = Object.values(GROUPS)
  .flat()
  .map((name) => `live.name.${name}`);
export const UNITS = Object.values(UNIT_IDS);
export const STATES = [
  "normal",
  "warning",
  "critical",
  "throttled",
  "none",
  "ac",
  "battery",
  "ups",
].map((state) => `live.state.${state}`);

/** @param {Messages} messages @param {number} value @param {Intl.NumberFormatOptions} options */
const numberText = (messages, value, options) =>
  new Intl.NumberFormat(messages.language(), options).format(value);

/** A reading's value with its unit. @param {Messages} messages @param {number | string} value @param {string} unit */
export function valueText(messages, value, unit) {
  if (typeof value === "string") return messages.t(`live.state.${value}`);
  if (unit === "%")
    return numberText(messages, value / 100, { style: "percent", maximumFractionDigits: 0 });
  if (unit === "bytes") {
    const power = Math.floor(Math.log2(Math.max(1, value)) / 10);
    const step = Math.min(BYTES.length - 1, power);
    const digits = { maximumFractionDigits: step < 3 ? 0 : 1 };
    return `${numberText(messages, value / 1024 ** step, digits)} ${BYTES[step]}`;
  }
  const digits = unit === "tokens/s" && value < 100 ? 1 : 0;
  const count = Number(value.toFixed(digits));
  return messages.t(UNIT_IDS[unit] ?? "", {
    count,
    value: numberText(messages, count, { maximumFractionDigits: digits }),
  });
}

/** Where a reading came from and when. @param {Messages} messages @param {import("./reading.js").Known} reading */
export const sourceText = (messages, { source, at }) =>
  messages.t("live.source", {
    source,
    time: new Intl.DateTimeFormat(messages.language(), { timeStyle: "medium" }).format(at),
  });

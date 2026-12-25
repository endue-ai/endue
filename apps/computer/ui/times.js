// How long acts take (ADR 0900), as the core measured them since the desk started: each kind with how
// often it ran, its middle time and the one nineteen in twenty stay under.

/**
 * @typedef {{ method: string, count: number, middle: number, slow: number }} ActTime
 * @typedef {import("./words.js").Say} Say
 */

/** What each kind of act is called: a command's title, or words of its own. */
const NAMES = /** @type {Record<string, string>} */ ({
  "computer.input.click": "command.click",
  "computer.input.type": "command.type",
  "computer.input.keys": "command.keys",
  "computer.input.scroll": "command.scroll",
  "computer.input.move": "command.move",
  "computer.input.drag": "command.drag",
  "computer.ax.perform": "times.press",
  "computer.ax.set": "command.fill",
  "computer.apps.launch": "command.open",
  "computer.apps.activate": "command.switch",
  "computer.apps.hide": "command.hide",
  "computer.apps.quit": "command.quit",
  "computer.files.open": "times.openFile",
  "computer.pages.open": "times.openPage",
  "computer.windows.act": "times.window",
  "computer.do": "command.do",
});

/** The name of `method`, without the app's own name a command's title begins with. */
export function actName(/** @type {string} */ method, /** @type {Say} */ t) {
  const id = NAMES[method];
  if (!id) return method;
  const title = t(id);
  return id.startsWith("command.") ? title.replace(/^[^:：]+[:：]\s*/, "") : title;
}

/** `ms` as a person reads it: milliseconds up to a second, then seconds to a tenth. */
export function took(/** @type {number} */ ms, /** @type {string} */ language) {
  const [value, unit] = ms < 1_000 ? [Math.round(ms), "millisecond"] : [ms / 1_000, "second"];
  const format = { style: "unit", unit, unitDisplay: "short", maximumFractionDigits: 1 };
  return new Intl.NumberFormat(language, /** @type {any} */ (format)).format(value);
}

/** Each kind of act as a row, the one that ran most first. */
export const timeRows = (
  /** @type {ActTime[]} */ times,
  /** @type {Say} */ t,
  /** @type {string} */ language,
) =>
  [...times]
    .sort((a, b) => b.count - a.count)
    .map(({ method, count, middle, slow }) => ({
      name: actName(method, t),
      count: t("times.count", { count }),
      detail: t("times.row", { middle: took(middle, language), slow: took(slow, language) }),
    }));

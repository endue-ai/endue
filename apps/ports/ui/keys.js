// The keys of the window: one for each filter, while the window has the keys.

/** The command each key runs. */
export const KEYS = {
  "/": "endue.ports.filter-text",
  o: "endue.ports.filter-owner",
  p: "endue.ports.filter-project",
  l: "endue.ports.filter-left",
  n: "endue.ports.filter-network",
};

/** The same keys where they type something else, as on a Korean keyboard. */
const CODES = { Slash: "/", KeyO: "o", KeyP: "p", KeyL: "l", KeyN: "n" };

const TYPING = "input, select, textarea, [contenteditable]";

/**
 * The command a key press runs, or undefined.
 * @param {KeyboardEvent} event
 * @returns {string | undefined}
 */
export function commandOf(event) {
  if (event.defaultPrevented || event.isComposing) return undefined;
  if (event.ctrlKey || event.metaKey || event.altKey) return undefined;
  if (event.target instanceof Element && event.target.matches(TYPING)) return undefined;
  const latin = /^[ -~]$/.test(event.key);
  const key = latin ? event.key.toLowerCase() : CODES[/** @type {"KeyO"} */ (event.code)];
  return KEYS[/** @type {"o"} */ (key)];
}

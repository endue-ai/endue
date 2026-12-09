// What the keys say on screen (AW-03), without the DOM: the line's few keys for the selected row
// (keys.js `LINE` names them per list), each with its keycap and a capitalised word, and the keys
// card `?` opens, every binding of a view once, grouped under headings: what acts on the row, what
// opens something, and the list's (or the pane's) own keys.

import { actionFor, BINDINGS, LINE, labelOf } from "./keys.js";
import { t } from "./words.js";

/**
 * @typedef {import("./keys.js").ViewName} ViewName
 * @typedef {import("./keys.js").LineRow} LineRow
 * @typedef {import("./actions.js").Item} Item
 * @typedef {{ key: string, action: string, cap: string, word: string }} LineEntry
 * @typedef {{ keys: string[], cap: string, word: string }} CardEntry
 * @typedef {{ title: string, entries: CardEntry[] }} CardGroup
 */

/** The line holds at most this many keys. */
export const LINE_MAX = 5;

const CAPS = /** @type {Record<string, string>} */ ({
  Enter: "↵",
  " ": "Space",
  Escape: "Esc",
  ArrowUp: "↑",
  ArrowDown: "↓",
  ArrowLeft: "←",
  ArrowRight: "→",
  PageUp: "PgUp",
  PageDown: "PgDn",
  Backspace: "⌫",
});

/** How a key reads on its cap. */
export const capOf = (/** @type {string} */ key) => CAPS[key] ?? key;

/** The key as `aria-keyshortcuts` names it: "Space", "Shift+R", "Enter". */
export const shortcutOf = (/** @type {string} */ key) =>
  key === " " ? "Space" : /^[A-Z]$/.test(key) ? `Shift+${key}` : key;

const press = (/** @type {string} */ key) => ({ key, mod: false, shift: false, alt: false });

/**
 * The keys the line shows for a row of `view`: those that act on it now, five at most.
 * @param {ViewName} view
 * @param {LineRow} row
 * @returns {LineEntry[]}
 */
export function lineOf(view, row) {
  return LINE[view]
    .filter((entry) => entry.when?.(row) ?? true)
    .slice(0, LINE_MAX)
    .map((entry) => ({
      key: entry.key,
      action: actionFor(view, press(entry.key)) ?? "",
      cap: capOf(entry.key),
      word: capitalised(labelOf(entry.word)),
    }));
}

/**
 * A drawn row as the line reads it: its item, its state (a container's own, or what the row says
 * of a project) and whether it is an open heading.
 * @param {import("./tree.js").RowSpec | undefined} spec
 * @returns {LineRow}
 */
export function rowOf(spec) {
  const item = spec?.item;
  const state = spec?.state ?? (item?.kind === "container" ? item.state : "");
  return { item, state, open: spec?.el.getAttribute("aria-expanded") === "true" };
}

/** What the line calls the selected row, or "" when it has no name of its own. */
export function nameOf(/** @type {Item | undefined} */ item) {
  if (!item) return "";
  if (item.kind === "image") return item.ref;
  if (item.kind === "section")
    return item.section === "standalone"
      ? t("help.otherContainers")
      : item.section.replace(/^\w+:/, "");
  return "name" in item ? item.name : "";
}

/** Actions that open something: the detail, the logs, a shell, a file, a port. */
const OPEN = new Set([
  ...["activate", "inspect", "logs", "shell", "openPort", "openImage", "history", "openFile"],
]);
/** Actions on the list or the pane itself rather than on its row. */
const OWN = new Set([
  ...["search", "mark", "markAll", "nextSort", "reverseSort", "escape", "refresh", "help"],
  ...["toggleAll", "pruneImages", "pruneVolumes", "pruneNetworks", "back", "up", "end", "top"],
  ...["next", "previous", "first", "last", "pageDown", "pageUp", "collapse", "expand"],
  ...["prevTab", "nextTab", "overview", "containers", "compose", "images", "volumes", "networks"],
]);

/** Actions that read as one entry, with the id of their word (`help.pair.`). */
const PAIRS = /** @type {Array<[string[], string]>} */ ([
  [["previous", "next"], "move"],
  [["first", "last"], "firstLast"],
  [["pageUp", "pageDown"], "page"],
  [["collapse", "expand"], "fold"],
  [["prevTab", "nextTab"], "tabs"],
  [["top", "end"], "lines"],
  [["overview", "containers", "compose", "images", "volumes", "networks"], "lists"],
]);

/** Ids (`help.word.`) of the words for actions whose binding has no label, or a label that says too little. */
const WORDS = /** @type {Record<string, string>} */ ({
  activate: "open",
  inspect: "detail",
  mark: "mark",
  up: "up",
  help: "keys",
  toggleAll: "allRunning",
  openPort: "browser",
});

/** The ids (`help.this.`) of what the row group is called in each view. */
const THIS = /** @type {Record<ViewName, string>} */ ({
  overview: "overview",
  containers: "container",
  compose: "project",
  images: "image",
  volumes: "volume",
  networks: "network",
  logs: "lines",
  inspect: "container",
});

const capitalised = (/** @type {string} */ text) => text.charAt(0).toUpperCase() + text.slice(1);

/**
 * Every binding of `view` once, grouped: the row's own keys, what opens something, and the list's
 * (the pane's) keys. Keys of one action, and of an action and its pair, share an entry.
 * @param {ViewName} view
 * @returns {CardGroup[]}
 */
export function groupsOf(view) {
  const pane = view === "logs" || view === "inspect";
  /** @type {Map<string, CardEntry & { group: number, order: number[] }>} */
  const entries = new Map();
  for (const binding of BINDINGS[view]) {
    const pair = PAIRS.find(([actions]) => actions.includes(binding.action));
    const id = pair ? pair[0].join() : binding.action;
    // ↑ before ↓, Home before End: a pair's keys go in the order of its actions.
    const order = pair ? pair[0].indexOf(binding.action) : 0;
    const found = entries.get(id);
    if (found) {
      const at = found.order.findIndex((o) => o > order);
      found.keys.splice(at < 0 ? found.keys.length : at, 0, binding.key);
      found.order.splice(at < 0 ? found.order.length : at, 0, order);
      continue;
    }
    const back = pane ? "backToList" : "clearMarks";
    const word = pair
      ? t(`help.pair.${pair[1]}`)
      : binding.action === "escape"
        ? t(`help.word.${back}`)
        : WORDS[binding.action]
          ? t(`help.word.${WORDS[binding.action]}`)
          : capitalised(labelOf(binding.label));
    const group = OPEN.has(binding.action) ? 1 : OWN.has(binding.action) ? 2 : 0;
    entries.set(id, { keys: [binding.key], cap: "", word, group, order: [order] });
  }
  const titles = [
    t(`help.this.${THIS[view]}`),
    t("help.opens"),
    pane ? t("help.pane") : t("help.list"),
  ];
  return titles
    .map((title, group) => ({
      title,
      entries: [...entries.values()]
        .filter((entry) => entry.group === group)
        .map(({ keys, word }) => ({ keys, cap: capsOf(keys), word })),
    }))
    .filter((group) => group.entries.length > 0);
}

/** The caps of an entry's keys: "1–6" for the six lists, the others side by side. */
function capsOf(/** @type {string[]} */ keys) {
  if (keys.length === 6 && keys.every((key, index) => key === String(index + 1))) return "1–6";
  return keys.map(capOf).join(" ");
}

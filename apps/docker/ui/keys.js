// The keys inside the Docker surface, one table per view: single letters, as keyboard container
// tools do, 1 to 6 to switch lists, [ and ] to switch the pane's tabs. Chords with Mod or Alt are
// never taken (the desk's keymap gets them), and Tab is left to move between the list and the pane.
// Pure: `actionFor` maps a key press to an action name, `hints` lists them, `LINE` names the few a
// list offers on its key line (key-help.js picks them for the selected row).

import { t } from "./words.js";

/**
 * @typedef {"overview" | "containers" | "compose" | "images" | "volumes" | "networks" | "logs" | "inspect"} ViewName
 * @typedef {{ key: string, mod: boolean, shift: boolean, alt: boolean }} KeyPress
 * @typedef {{ key: string, action: string, label: string }} Binding The label is an id of `keys.label.`.
 */

/** The lists, in the order of their number keys. */
export const LISTS = /** @type {const} */ ([
  "overview",
  "containers",
  "compose",
  "images",
  "volumes",
  "networks",
]);

/** Actions the view answers itself, without the controller. */
export const VIEW_ONLY = new Set([
  ...["next", "previous", "first", "last", "pageDown", "pageUp", "collapse", "expand"],
  ...["activate", "mark", "markAll", "escape", "search", "end", "top", "toggleWrap"],
  ...["prevTab", "nextTab", "up"],
]);

/** @type {Binding[]} */
const MOVE = [
  { key: "ArrowDown", action: "next", label: "" },
  { key: "n", action: "next", label: "" },
  { key: "ArrowUp", action: "previous", label: "" },
  { key: "p", action: "previous", label: "" },
  { key: "Home", action: "first", label: "" },
  { key: "End", action: "last", label: "" },
  { key: "PageDown", action: "pageDown", label: "" },
  { key: "PageUp", action: "pageUp", label: "" },
  { key: "ArrowLeft", action: "collapse", label: "" },
  { key: "ArrowRight", action: "expand", label: "" },
];

/** The list `name` is, or was in an older version's saved state; undefined when none is. */
export const listNamed = (/** @type {string} */ name) =>
  LISTS.find((list) => list === (name === "system" ? "overview" : name));

/** @type {Binding[]} */
const SWITCH = LISTS.map((name, index) => ({ key: String(index + 1), action: name, label: "" }));

/** @type {Binding[]} */
const COMMON = [
  { key: "g", action: "refresh", label: "refresh" },
  { key: "?", action: "help", label: "keys" },
  ...SWITCH,
  ...MOVE,
];

/** Search, marks and sort, over every list but the overview. @type {Binding[]} */
const LIST = [
  { key: "/", action: "search", label: "search" },
  { key: " ", action: "mark", label: "" },
  { key: "M", action: "markAll", label: "markAll" },
  { key: "S", action: "nextSort", label: "sort" },
  { key: "Z", action: "reverseSort", label: "reverse" },
  { key: "Escape", action: "escape", label: "" },
];

/** The pane's tabs and the way back to the list. @type {Binding[]} */
const PANE = [
  { key: "[", action: "prevTab", label: "" },
  { key: "]", action: "nextTab", label: "tabs" },
  { key: "q", action: "back", label: "back" },
  { key: "Escape", action: "escape", label: "" },
];

/** @type {Record<ViewName, Binding[]>} */
export const BINDINGS = {
  overview: [
    { key: "Enter", action: "activate", label: "open" },
    { key: "c", action: "switchContext", label: "context" },
    { key: "X", action: "pruneSystem", label: "cleanUp" },
    ...COMMON,
  ],
  containers: [
    { key: "s", action: "start", label: "start" },
    { key: "x", action: "stop", label: "stop" },
    { key: "r", action: "restart", label: "restart" },
    { key: "P", action: "togglePause", label: "pause" },
    { key: "K", action: "kill", label: "kill" },
    { key: "D", action: "remove", label: "remove" },
    { key: "l", action: "logs", label: "logs" },
    { key: "e", action: "shell", label: "shell" },
    { key: "w", action: "openPort", label: "browser" },
    { key: "Enter", action: "inspect", label: "detail" },
    { key: "i", action: "inspect", label: "" },
    { key: "a", action: "toggleAll", label: "allRunning" },
    ...LIST,
    ...COMMON,
  ],
  compose: [
    { key: "u", action: "up", label: "up" },
    { key: "D", action: "down", label: "down" },
    { key: "s", action: "composeStart", label: "start" },
    { key: "x", action: "composeStop", label: "stop" },
    { key: "r", action: "composeRestart", label: "restart" },
    { key: "U", action: "composePull", label: "pull" },
    { key: "l", action: "logs", label: "logs" },
    { key: "o", action: "openFile", label: "openFile" },
    { key: "Enter", action: "activate", label: "" },
    ...LIST,
    ...COMMON,
  ],
  images: [
    { key: "Enter", action: "openImage", label: "detail" },
    { key: "h", action: "history", label: "history" },
    { key: "R", action: "run", label: "run" },
    { key: "U", action: "pull", label: "pull" },
    { key: "B", action: "build", label: "build" },
    { key: "D", action: "removeImage", label: "remove" },
    { key: "X", action: "pruneImages", label: "prune" },
    ...LIST,
    ...COMMON,
  ],
  volumes: [
    { key: "D", action: "removeVolume", label: "remove" },
    { key: "X", action: "pruneVolumes", label: "prune" },
    ...LIST,
    ...COMMON,
  ],
  networks: [
    { key: "D", action: "removeNetwork", label: "remove" },
    { key: "X", action: "pruneNetworks", label: "prune" },
    ...LIST,
    ...COMMON,
  ],
  logs: [
    { key: "f", action: "toggleFollow", label: "follow" },
    { key: "t", action: "toggleTimestamps", label: "times" },
    { key: "w", action: "toggleWrap", label: "wrap" },
    { key: "/", action: "search", label: "search" },
    { key: "c", action: "clearLogs", label: "clear" },
    { key: "g", action: "refresh", label: "reload" },
    ...PANE,
    { key: "?", action: "help", label: "keys" },
    { key: "End", action: "end", label: "" },
    { key: "Home", action: "top", label: "" },
  ],
  inspect: [
    { key: "s", action: "start", label: "start" },
    { key: "x", action: "stop", label: "stop" },
    { key: "r", action: "restart", label: "restart" },
    { key: "D", action: "remove", label: "remove" },
    { key: "l", action: "logs", label: "logs" },
    { key: "e", action: "shell", label: "shell" },
    { key: "w", action: "openPort", label: "browser" },
    { key: "Enter", action: "activate", label: "" },
    { key: "Backspace", action: "up", label: "" },
    { key: "y", action: "copyOut", label: "copyOut" },
    { key: "Y", action: "copyIn", label: "copyIn" },
    ...PANE,
    ...COMMON,
  ],
};

/**
 * What the key line under a list offers for the selected row (AW-03): each list names its own, in
 * order, and the line takes the first five whose `when` holds for the row (no `when`: any row, and
 * none). A key that cannot act on the row is left off: Start on a running container, Stop on a
 * stopped one. With no row (an empty list) only the list's own keys hold.
 * @typedef {{ item: import("./actions.js").Item | undefined, state: string, open: boolean }} LineRow
 * @typedef {{ key: string, word: string, when?: (row: LineRow) => boolean }} LineKey The word is an id of `keys.label.`.
 */
const kind = (/** @type {string} */ name) => (/** @type {LineRow} */ row) =>
  row.item?.kind === name;
const none = (/** @type {LineRow} */ row) => row.item === undefined;
/** A container in one of `states`. */
const container = (/** @type {string[]} */ states) => (/** @type {LineRow} */ row) =>
  row.item?.kind === "container" && states.includes(row.state);
const LIVE = ["running", "paused", "restarting"];
const STOPPED = ["exited", "created"];
const ANY_CONTAINER = [...LIVE, ...STOPPED];
const project = (/** @type {(state: string) => boolean} */ test) => (/** @type {LineRow} */ row) =>
  row.item?.kind === "project" && test(row.state);
/** @type {LineKey[]} */
const OWN = [
  { key: "/", word: "search", when: none },
  { key: "g", word: "refresh", when: none },
];

/** @type {Record<ViewName, LineKey[]>} */
export const LINE = {
  overview: [
    { key: "Enter", word: "open", when: kind("goto") },
    { key: "c", word: "context" },
    { key: "g", word: "refresh" },
  ],
  containers: [
    { key: "Enter", word: "detail", when: kind("container") },
    { key: "l", word: "logs", when: kind("container") },
    { key: "e", word: "shell", when: container(["running"]) },
    { key: "x", word: "stop", when: container(LIVE) },
    { key: "s", word: "start", when: container(STOPPED) },
    { key: "r", word: "restart", when: container(ANY_CONTAINER) },
    { key: " ", word: "mark", when: kind("section") },
    { key: "ArrowLeft", word: "fold", when: (row) => row.item?.kind === "section" && row.open },
    { key: "ArrowRight", word: "unfold", when: (row) => row.item?.kind === "section" && !row.open },
    ...OWN,
  ],
  compose: [
    { key: "Enter", word: "logs", when: kind("project") },
    { key: "u", word: "up", when: kind("project") },
    { key: "x", word: "stop", when: project((state) => state !== "exited") },
    { key: "s", word: "start", when: project((state) => state === "exited") },
    { key: "r", word: "restart", when: kind("project") },
    {
      key: "o",
      word: "openFile",
      when: (row) => row.item?.kind === "project" && row.item.files.length > 0,
    },
    { key: "Enter", word: "detail", when: kind("container") },
    { key: "l", word: "logs", when: kind("container") },
    ...OWN,
  ],
  images: [
    { key: "Enter", word: "detail", when: kind("image") },
    { key: "R", word: "run", when: kind("image") },
    { key: "h", word: "history", when: kind("image") },
    { key: "U", word: "pull", when: (row) => row.item?.kind === "image" && !row.item.dangling },
    { key: "D", word: "remove", when: kind("image") },
    ...OWN,
  ],
  volumes: [{ key: "D", word: "remove", when: kind("volume") }, ...OWN],
  networks: [
    { key: "D", word: "remove", when: (row) => row.item?.kind === "network" && !row.item.builtin },
    ...OWN,
  ],
  logs: [
    { key: "f", word: "follow" },
    { key: "t", word: "times" },
    { key: "w", word: "wrap" },
    { key: "/", word: "search" },
    { key: "q", word: "back" },
  ],
  inspect: [
    { key: "l", word: "logs", when: kind("container") },
    { key: "e", word: "shell", when: container(["running"]) },
    { key: "x", word: "stop", when: container(LIVE) },
    { key: "s", word: "start", when: container(STOPPED) },
    { key: "r", word: "restart", when: container(ANY_CONTAINER) },
    { key: "q", word: "back" },
    { key: "]", word: "nextTab" },
  ],
};

/**
 * The action a key press runs in a view, or undefined when the desk should have the key.
 * @param {ViewName} view
 * @param {KeyPress} press
 */
export function actionFor(view, press) {
  if (press.alt || press.mod) return undefined;
  return BINDINGS[view].find((binding) => binding.key === press.key)?.action;
}

/** What a binding's label id (or a key line's word id) says, in lower case. */
export const labelOf = (/** @type {string} */ id) => t(`keys.label.${id}`);

const KEY_NAMES = /** @type {Record<string, string>} */ ({ Enter: "↵", " ": "Space" });

/** The hint line of a view: "s start · x stop · …", then "1–6 lists" where they switch. */
export function hints(/** @type {ViewName} */ view) {
  const keys = BINDINGS[view]
    .filter((binding) => binding.label !== "")
    .map((binding) => `${KEY_NAMES[binding.key] ?? binding.key} ${labelOf(binding.label)}`);
  if (BINDINGS[view].some((binding) => binding.key === "1")) keys.push(t("keys.lists"));
  return keys.join(" · ");
}

/**
 * A DOM keyboard event as a key press. Mod is Meta on macOS and Control elsewhere; either counts.
 * @param {{ key: string, metaKey: boolean, ctrlKey: boolean, shiftKey: boolean, altKey: boolean }} event
 * @returns {KeyPress}
 */
export function pressOf(event) {
  return {
    key: event.key,
    mod: event.metaKey || event.ctrlKey,
    shift: event.shiftKey,
    alt: event.altKey,
  };
}

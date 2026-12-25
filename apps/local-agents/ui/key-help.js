// What the keys say on screen, without the DOM: the key line's few keys for the selected row (at
// most five, those that act on it now, a keycap and a capitalised word each), and the card `?` or
// All keys opens, every key of a view once, grouped under headings: the row's own keys, the list's,
// then the keys that work everywhere. The tables hold message ids; the words are asked for as a
// line or the card is drawn, in the language of the moment.

import { t } from "./say.js";

/**
 * @typedef {import("./agents.js").ViewName} ViewName
 * @typedef {import("./model.js").ViewModel} ViewModel
 * @typedef {import("./model.js").CardModel} CardModel
 * @typedef {import("./model.js").RunModel} RunModel
 * @typedef {import("./detect.js").Status} Status
 * @typedef {{ key: string, cap: string, word: string }} LineKey
 * @typedef {{ name: string, keys: LineKey[] }} Line
 * @typedef {[title: string, keys: [cap: string, word: string][]]} KeyGroup
 * @typedef {[title: string, keys: [cap: string, word: string][]]} Group Ids, not words.
 */

/** The line holds at most this many keys. */
export const LINE_MAX = 5;

/** How a key reads on its cap. */
export const capOf = (/** @type {string} */ key) => (key === "Enter" ? "↵" : key);

/** The key as `aria-keyshortcuts` names it: "Enter", "r", "Shift+D". */
export const shortcutOf = (/** @type {string} */ key) =>
  /^[A-Z]$/.test(key) ? `Shift+${key}` : key;

/** @type {Record<ViewName, Group[]>} */
const GROUPS = {
  agents: [
    [
      "thisAgent",
      [
        ["↵", "chatWith"],
        ["c", "copyInstall"],
      ],
    ],
    [
      "agents",
      [
        ["↑↓", "pick"],
        ["r", "act.lookAgain"],
      ],
    ],
  ],
  chat: [
    [
      "writing",
      [
        ["i", "write"],
        ["↵", "send"],
        ["⇧↵", "newLine"],
      ],
    ],
    [
      "thisConversation",
      [
        ["n", "newConversation"],
        ["a", "agent"],
        ["m", "model"],
        ["x", "act.stop"],
      ],
    ],
  ],
  compare: [
    [
      "writing",
      [
        ["i", "write"],
        ["↵", "askPicked"],
      ],
    ],
    ["answers", [["x", "act.stop"]]],
  ],
  board: [
    [
      "thisCard",
      [
        ["r", "act.run"],
        ["x", "act.stop"],
        ["[ ]", "move"],
        ["a", "agent"],
        ["↵", "act.open"],
        ["D", "act.remove"],
      ],
    ],
    [
      "board",
      [
        ["←→↑↓", "pick"],
        ["n", "newCard"],
        ["C", "clearDone"],
      ],
    ],
  ],
  activity: [
    [
      "thisRun",
      [
        ["↵", "act.open"],
        ["x", "act.stop"],
      ],
    ],
    [
      "runs",
      [
        ["↑↓", "pick"],
        ["X", "act.stopAll"],
      ],
    ],
  ],
};

/** @type {Group} */
const EVERYWHERE = [
  "everywhere",
  [
    ["1–5", "views"],
    ["Esc", "leave"],
    ["?", "toggle"],
  ],
];

/** A key's word: `act.` ids are the words of buttons too, the others are the keys' own. */
const word = (/** @type {string} */ id) => t(id.startsWith("act.") ? id : `key.${id}`);

/** Every key of a view, once, under headings, for the keys card. */
export function keyGroups(/** @type {ViewName} */ view) {
  return /** @type {KeyGroup[]} */ (
    [...GROUPS[view], EVERYWHERE].map(([title, keys]) => [
      t(`keys.${title}`),
      keys.map(([cap, id]) => [cap, word(id)]),
    ])
  );
}

const k = (/** @type {string} */ key, /** @type {string} */ id) => ({
  key,
  cap: capOf(key),
  word: word(id),
});

/** @type {Record<ViewName, (model: ViewModel, row: unknown) => { name: string, keys: (LineKey | false | undefined)[] }>} */
const LINES = {
  agents: (_, row) => {
    const agent = /** @type {Status | undefined} */ (row);
    return {
      name: agent?.name ?? "",
      keys: [
        agent?.state === "ready" && k("Enter", "act.chat"),
        agent?.state === "missing" && k("c", "act.copy"),
        k("r", "act.lookAgain"),
      ],
    };
  },
  chat: ({ chat }) => ({
    name: chat.name,
    keys: [
      chat.ready && k("i", "write"),
      k("n", "newConversation"),
      k("a", "agent"),
      chat.ready && k("m", "model"),
      chat.running && k("x", "act.stop"),
    ],
  }),
  compare: ({ compare }) => ({
    name: "",
    keys: [k("i", "write"), compare.running && k("x", "act.stop")],
  }),
  board: ({ board }) => {
    const card = board.open;
    const going = card?.state === "running" || card?.state === "waiting";
    const done = board.columns.some((c) => c.id === "done" && c.cards.length > 0);
    return {
      name: card?.title ?? "",
      keys: [
        card &&
          (going ? k("x", "act.stop") : k("r", card.state === "todo" ? "act.run" : "act.runAgain")),
        card && k("a", "agent"),
        card && k("D", "act.remove"),
        k("n", "newCard"),
        done && k("C", "clearDone"),
      ],
    };
  },
  activity: ({ activity, busy }, row) => {
    const run = /** @type {RunModel | undefined} */ (row);
    return {
      name: run?.name ?? "",
      keys: [
        run && activity.open?.id !== run.id && k("Enter", "act.open"),
        run?.status === "running" && k("x", "act.stop"),
        busy > 0 && k("X", "act.stopAll"),
      ],
    };
  },
};

/**
 * The selected row's name and the keys that act on it now, five at most.
 * @param {ViewName} view
 * @param {ViewModel} model
 * @param {unknown} row The view's selected row: a program, or a run; a card is the model's own.
 * @returns {Line}
 */
export function lineOf(view, model, row) {
  const line = LINES[view](model, row);
  return {
    name: line.name,
    keys: line.keys.filter((key) => key !== false && key !== undefined).slice(0, LINE_MAX),
  };
}

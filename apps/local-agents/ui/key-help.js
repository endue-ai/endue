// What the keys say on screen, without the DOM: the key line's few keys for the selected row (at
// most five, those that act on it now, a keycap and a capitalised word each), and the card `?` or
// All keys opens, every key of a view once, grouped under headings: the row's own keys, the list's,
// then the keys that work everywhere.

/**
 * @typedef {import("./agents.js").ViewName} ViewName
 * @typedef {import("./model.js").ViewModel} ViewModel
 * @typedef {import("./model.js").CardModel} CardModel
 * @typedef {import("./model.js").RunModel} RunModel
 * @typedef {import("./detect.js").Status} Status
 * @typedef {{ key: string, cap: string, word: string }} LineKey
 * @typedef {{ name: string, keys: LineKey[] }} Line
 * @typedef {[title: string, keys: [cap: string, word: string][]]} KeyGroup
 */

/** The line holds at most this many keys. */
export const LINE_MAX = 5;

/** How a key reads on its cap. */
export const capOf = (/** @type {string} */ key) => (key === "Enter" ? "↵" : key);

/** The key as `aria-keyshortcuts` names it: "Enter", "r", "Shift+D". */
export const shortcutOf = (/** @type {string} */ key) =>
  /^[A-Z]$/.test(key) ? `Shift+${key}` : key;

/** @type {Record<ViewName, KeyGroup[]>} */
const GROUPS = {
  agents: [
    [
      "This agent",
      [
        ["↵", "Chat with it"],
        ["c", "Copy the install command"],
      ],
    ],
    [
      "Agents",
      [
        ["↑↓", "Pick"],
        ["r", "Look again"],
      ],
    ],
  ],
  chat: [
    [
      "Writing",
      [
        ["i", "Write"],
        ["↵", "Send"],
        ["⇧↵", "New line"],
      ],
    ],
    [
      "This conversation",
      [
        ["n", "New conversation"],
        ["a", "Agent"],
        ["m", "Model"],
        ["x", "Stop"],
      ],
    ],
  ],
  compare: [
    [
      "Writing",
      [
        ["i", "Write"],
        ["↵", "Ask every agent picked"],
      ],
    ],
    ["Answers", [["x", "Stop"]]],
  ],
  board: [
    [
      "This card",
      [
        ["r", "Run"],
        ["x", "Stop"],
        ["[ ]", "Move"],
        ["a", "Agent"],
        ["↵", "Open"],
        ["D", "Remove"],
      ],
    ],
    [
      "Board",
      [
        ["←→↑↓", "Pick"],
        ["n", "New card"],
        ["C", "Clear Done"],
      ],
    ],
  ],
  activity: [
    [
      "This run",
      [
        ["↵", "Open"],
        ["x", "Stop"],
      ],
    ],
    [
      "Runs",
      [
        ["↑↓", "Pick"],
        ["X", "Stop all"],
      ],
    ],
  ],
};

/** @type {KeyGroup} */
const EVERYWHERE = [
  "Everywhere",
  [
    ["1–5", "Views"],
    ["Esc", "Leave a text field, or close this list"],
    ["?", "Show or hide this list"],
  ],
];

/** Every key of a view, once, under headings, for the keys card. */
export function keyGroups(/** @type {ViewName} */ view) {
  return [...GROUPS[view], EVERYWHERE];
}

const k = (/** @type {string} */ key, /** @type {string} */ word) => ({
  key,
  cap: capOf(key),
  word,
});

/** @type {Record<ViewName, (model: ViewModel, row: unknown) => { name: string, keys: (LineKey | false | undefined)[] }>} */
const LINES = {
  agents: (_, row) => {
    const agent = /** @type {Status | undefined} */ (row);
    return {
      name: agent?.name ?? "",
      keys: [
        agent?.state === "ready" && k("Enter", "Chat"),
        agent?.state === "missing" && k("c", "Copy"),
        k("r", "Look again"),
      ],
    };
  },
  chat: ({ chat }) => ({
    name: chat.name,
    keys: [
      chat.ready && k("i", "Write"),
      k("n", "New conversation"),
      k("a", "Agent"),
      chat.ready && k("m", "Model"),
      chat.running && k("x", "Stop"),
    ],
  }),
  compare: ({ compare }) => ({
    name: "",
    keys: [k("i", "Write"), compare.running && k("x", "Stop")],
  }),
  board: ({ board }) => {
    const card = board.open;
    const going = card?.state === "running" || card?.state === "waiting";
    const done = board.columns.some((c) => c.id === "done" && c.cards.length > 0);
    return {
      name: card?.title ?? "",
      keys: [
        card && (going ? k("x", "Stop") : k("r", card.state === "todo" ? "Run" : "Run again")),
        card && k("a", "Agent"),
        card && k("D", "Remove"),
        k("n", "New card"),
        done && k("C", "Clear Done"),
      ],
    };
  },
  activity: ({ activity, busy }, row) => {
    const run = /** @type {RunModel | undefined} */ (row);
    return {
      name: run?.name ?? "",
      keys: [
        run && activity.open?.id !== run.id && k("Enter", "Open"),
        run?.status === "running" && k("x", "Stop"),
        busy > 0 && k("X", "Stop all"),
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

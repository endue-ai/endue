// The toolbar over a list, every control the small control's height: a search field that names
// the list, with `?` at its end for the forms it understands (view-query-card.js), the state chips,
// the sort and its direction, how many rows show in words; and under it, while rows are marked,
// how many and what can be done to all of them.

import { el } from "./dom.js";
import { CHIPS, chipOf, SORTS, withChip } from "./query.js";
import { createQueryCard } from "./view-query-card.js";

/**
 * @typedef {import("./query.js").Prefs} Prefs
 * @typedef {(action: string, ...args: unknown[]) => unknown} Act
 */

const SORT_TITLES = /** @type {Record<string, string>} */ ({
  name: "Name",
  state: "State",
  cpu: "CPU",
  memory: "Memory",
  uptime: "Uptime",
  image: "Image",
  size: "Size",
  created: "Created",
  used: "Used by",
});

/** What the marks bar offers on each list: label, action, variant. */
const BULK = /** @type {Record<string, Array<[string, string, string]>>} */ ({
  containers: [
    ["Start", "start", ""],
    ["Stop", "stop", ""],
    ["Restart", "restart", ""],
    ["Pause", "togglePause", ""],
    ["Remove", "remove", "danger"],
  ],
  compose: [
    ["Start", "start", ""],
    ["Stop", "stop", ""],
    ["Restart", "restart", ""],
    ["Remove", "remove", "danger"],
  ],
  images: [["Remove", "removeImage", "danger"]],
  volumes: [["Remove", "removeVolume", "danger"]],
  networks: [["Remove", "removeNetwork", "danger"]],
});

/** What each list holds, one and many: the placeholder and the count name it. */
const NOUNS = /** @type {Record<string, [string, string]>} */ ({
  containers: ["container", "containers"],
  compose: ["project", "projects"],
  images: ["image", "images"],
  volumes: ["volume", "volumes"],
  networks: ["network", "networks"],
});

/** "8 containers", "3 of 8 containers", "1 image", "No images". */
export function countWords(
  /** @type {string} */ list,
  /** @type {number} */ shown,
  /** @type {number} */ total,
) {
  const [one, many] = NOUNS[list] ?? ["row", "rows"];
  const noun = total === 1 ? one : many;
  if (total === 0) return `No ${many}`;
  return shown === total ? `${total} ${noun}` : `${shown} of ${total} ${noun}`;
}

/**
 * @param {Document} doc
 * @param {Act} act
 */
export function createToolbar(doc, act) {
  const byId = (/** @type {string} */ id) => /** @type {HTMLElement} */ (doc.getElementById(id));
  const form = byId("toolbar");
  const search = /** @type {HTMLInputElement} */ (byId("search"));
  const chips = byId("chips");
  const sort = /** @type {HTMLSelectElement} */ (byId("sort"));
  const dir = byId("sort-dir");
  const count = byId("count");
  const marks = byId("marks");
  const marksCount = byId("marks-count");
  const marksActions = byId("marks-actions");
  let list = "";
  /** @type {Prefs} */
  let prefs = { query: "", sort: { key: "name", desc: false } };
  const forms = createQueryCard(doc, {
    card: byId("query-card"),
    button: byId("query-help"),
    list: () => list,
  });

  form.addEventListener("submit", (event) => event.preventDefault());
  search.addEventListener("input", () => void act("query", search.value));
  sort.addEventListener("change", () => void act("sort", sort.value, prefs.sort.desc));
  dir.addEventListener("click", () => void act("sort", prefs.sort.key, !prefs.sort.desc));
  chips.addEventListener("click", (event) => {
    const chip = /** @type {HTMLElement | null} */ (event.target)?.closest?.("[data-term]");
    if (chip)
      void act(
        "query",
        withChip(prefs.query, /** @type {HTMLElement} */ (chip).dataset.term ?? ""),
      );
  });

  return {
    search,
    /** Show the toolbar of `name` with its prefs, or hide it (the overview has none). */
    show(/** @type {string} */ name, /** @type {Prefs | undefined} */ next) {
      const has = name in SORTS;
      form.hidden = !has;
      if (!has) {
        marks.hidden = true;
        list = name;
        return;
      }
      const switched = name !== list;
      list = name;
      if (next) prefs = next;
      if (search.value !== prefs.query && doc.activeElement !== search) search.value = prefs.query;
      else if (switched) search.value = prefs.query;
      search.placeholder = `Search ${NOUNS[name]?.[1] ?? "the list"}`;
      if (switched) forms.close();
      const chosen = chipOf(prefs.query);
      // A chip that had the focus is drawn anew: the focus goes to the chip now chosen.
      const focused = chips.contains(doc.activeElement);
      chips.hidden = !CHIPS[name];
      chips.replaceChildren(
        ...(CHIPS[name] ?? []).map((chip) =>
          el(
            doc,
            "button",
            {
              type: "button",
              class: "desk-tab",
              "data-term": chip.term,
              "aria-pressed": chip.term === chosen ? "true" : "false",
            },
            chip.label,
          ),
        ),
      );
      if (focused)
        /** @type {HTMLElement | undefined} */ (
          chips.querySelectorAll('[aria-pressed="true"]')[0]
        )?.focus();
      const keys = SORTS[name] ?? [];
      sort.replaceChildren(
        ...keys.map((key) => el(doc, "option", { value: key }, SORT_TITLES[key] ?? key)),
      );
      sort.value = prefs.sort.key;
      sort.disabled = keys.length < 2;
      dir.textContent = prefs.sort.desc ? "↓" : "↑";
      dir.setAttribute(
        "aria-label",
        prefs.sort.desc ? "Sorted high to low; reverse (Z)" : "Sorted low to high; reverse (Z)",
      );
    },
    /** How many rows show of how many, naming what they are. */
    counted(/** @type {number} */ shown, /** @type {number} */ total) {
      count.textContent = countWords(list, shown, total);
    },
    /** Escape while the search's card is open is the card's: true when it closed it. */
    escape: (/** @type {KeyboardEvent} */ event) => forms.escape(event),
    /** The marks bar: how many are marked and what can be done to all of them. */
    marked(/** @type {number} */ n) {
      marks.hidden = n === 0 || !BULK[list];
      if (marks.hidden) return;
      marksCount.textContent = `${n} marked`;
      marksActions.replaceChildren(
        ...(BULK[list] ?? []).map(([label, action, variant]) =>
          el(
            doc,
            "button",
            {
              type: "button",
              class: `desk-btn desk-btn-${variant || "quiet"}`,
              "data-act": action,
            },
            label,
          ),
        ),
      );
    },
  };
}

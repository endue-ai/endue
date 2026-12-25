// The toolbar over a list, every control the small control's height: a search field that names
// the list, with `?` at its end for the forms it understands (view-query-card.js), the state chips,
// the sort and its direction, how many rows show in words; and under it, while rows are marked,
// how many and what can be done to all of them.

import { el } from "./dom.js";
import { CHIPS, chipOf, SORTS, withChip } from "./query.js";
import { createQueryCard } from "./view-query-card.js";
import { t } from "./words.js";

/**
 * @typedef {import("./query.js").Prefs} Prefs
 * @typedef {(action: string, ...args: unknown[]) => unknown} Act
 */

/** The message of each sort key's name. */
const SORT_TITLES = /** @type {Record<string, string>} */ ({
  name: "common.name",
  state: "toolbar.sort.state",
  cpu: "list.col.cpu",
  memory: "list.col.memory",
  uptime: "toolbar.sort.uptime",
  image: "common.image",
  size: "common.size",
  created: "common.created",
  used: "list.col.used",
});

/** What the marks bar offers on each list: label message, action, variant. */
const BULK = /** @type {Record<string, Array<[string, string, string]>>} */ ({
  containers: [
    ["common.start", "start", ""],
    ["common.stop", "stop", ""],
    ["common.restart", "restart", ""],
    ["common.pause", "togglePause", ""],
    ["common.remove", "remove", "danger"],
  ],
  compose: [
    ["common.start", "start", ""],
    ["common.stop", "stop", ""],
    ["common.restart", "restart", ""],
    ["common.remove", "remove", "danger"],
  ],
  images: [["common.remove", "removeImage", "danger"]],
  volumes: [["common.remove", "removeVolume", "danger"]],
  networks: [["common.remove", "removeNetwork", "danger"]],
});

/** The lists that have their own words for what they hold (the rest are "rows"). */
const NOUNS = new Set(["containers", "compose", "images", "volumes", "networks"]);

/** "8 containers", "3 of 8 containers", "1 image", "No images". */
export function countWords(
  /** @type {string} */ list,
  /** @type {number} */ shown,
  /** @type {number} */ total,
) {
  const kind = NOUNS.has(list) ? list : "row";
  if (total === 0) return t(`toolbar.none.${kind}`);
  return shown === total
    ? t(`toolbar.count.${kind}`, { count: total })
    : t(`toolbar.countOf.${kind}`, { shown, total, count: total });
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
  let lastMarked = 0;
  let lastCount = /** @type {[number, number] | undefined} */ (undefined);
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
      search.placeholder = t(NOUNS.has(name) ? `toolbar.search.${name}` : "toolbar.search.list");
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
        ...keys.map((key) =>
          el(doc, "option", { value: key }, t(SORT_TITLES[key] ?? "common.name")),
        ),
      );
      sort.value = prefs.sort.key;
      sort.disabled = keys.length < 2;
      dir.textContent = prefs.sort.desc ? "↓" : "↑";
      dir.setAttribute(
        "aria-label",
        t(prefs.sort.desc ? "toolbar.sortedDesc" : "toolbar.sortedAsc"),
      );
    },
    /** How many rows show of how many, naming what they are. */
    counted(/** @type {number} */ shown, /** @type {number} */ total) {
      lastCount = [shown, total];
      count.textContent = countWords(list, shown, total);
    },
    /** The words of what is drawn, in the desk's language now (the typed search stays). */
    relabel() {
      if (!(list in SORTS)) return;
      forms.relabel();
      this.show(list, prefs);
      if (lastCount) this.counted(...lastCount);
      this.marked(lastMarked);
    },
    /** Escape while the search's card is open is the card's: true when it closed it. */
    escape: (/** @type {KeyboardEvent} */ event) => forms.escape(event),
    /** The marks bar: how many are marked and what can be done to all of them. */
    marked(/** @type {number} */ n) {
      lastMarked = n;
      marks.hidden = n === 0 || !BULK[list];
      if (marks.hidden) return;
      marksCount.textContent = t("toolbar.marked", { count: n });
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
            t(label),
          ),
        ),
      );
    },
  };
}

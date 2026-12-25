// The launcher's DOM: the field, the Recent row, the grid in its parts and "Get more apps".
import { appFace, appMark, showError, showStatus } from "@endue-ai/ui";

/** Each part's title. */
const PART = {
  daily: "part.daily",
  other: "part.other",
  get: "get",
};

/**
 * @typedef {import("./model.js").Tile} Tile
 * @param {Document} doc
 * @param {{ type(text: string): void, move(step: "left" | "right" | "up" | "down"): void,
 *   launch(id?: string): void, close(): void }} on
 * @param {import("./words.js").Say} t
 */
export function createView(doc, on, t) {
  const el = (/** @type {string} */ id) => /** @type {HTMLElement} */ (doc.getElementById(id));
  const find = /** @type {HTMLInputElement} */ (el("find"));
  const [recentGroup, recent, allGroup, all, none, more, status, failed, getGroup, get] =
    /** @type {any[]} */ (
      [
        "recent-group",
        "recent",
        "all-group",
        "all",
        "none",
        "more",
        "status",
        "failed",
        "get-group",
        "get",
      ].map(el)
    );
  // No app matches: the whole list again, with the field ready for another name.
  el("show-all").addEventListener("click", () => {
    on.type("");
    find.focus();
  });
  const ARROWS = { ArrowLeft: "left", ArrowRight: "right", ArrowUp: "up", ArrowDown: "down" };

  find.addEventListener("input", () => on.type(find.value));
  doc.addEventListener("keydown", (event) => {
    const step = ARROWS[event.key];
    // Left and right stay the field's while it holds text: they move its caret.
    const caret = (step === "left" || step === "right") && find.value !== "";
    if (step && !caret) {
      event.preventDefault();
      on.move(step);
    } else if (event.key === "Enter" && !event.isComposing) {
      // Enter on a button of its own or a failure's Details is that one's, not the selected tile's.
      const at = /** @type {HTMLElement} */ (event.target);
      if (at.closest?.("button:not(.tile), summary")) return;
      event.preventDefault();
      on.launch();
    } else if (event.key === "Escape") {
      event.preventDefault();
      on.close();
    }
  });
  // A press on the ground around the grid puts the launcher away.
  doc.addEventListener("click", (event) => {
    const at = /** @type {Element | null} */ (event.target);
    if (!at?.closest("button, input, label, .desk-error-panel")) on.close();
  });

  /**
   * @param {Tile | import("./get.js").GetTile} tile
   * @param {string | undefined} selected
   * @param {string} where
   */
  const button = (tile, selected, where) => {
    const b = doc.createElement("button");
    b.type = "button";
    b.className = "desk-btn desk-btn-quiet tile";
    b.dataset.app = tile.id;
    b.tabIndex = -1;
    // An option of the grid's listbox; the field points at the selected one (SH-06).
    b.id = `${where}-${tile.id}`;
    b.setAttribute("role", "option");
    b.setAttribute("aria-selected", String(tile.id === selected));
    if (!tile.available) b.setAttribute("aria-disabled", "true");
    // The app's mark, as its windows and its notices show it (ADR 0944).
    const mark = appMark(appFace(tile), "lg", undefined, doc);
    const name = doc.createElement("span");
    name.className = "name";
    name.textContent = tile.name;
    b.append(mark, name);
    if ("get" in tile) offer(b, mark, tile);
    if (!tile.available) {
      const reason = doc.createElement("span");
      reason.className = "reason";
      reason.textContent = t("tile.cannot");
      b.append(reason);
    }
    b.addEventListener("click", () => on.launch(tile.id));
    return b;
  };

  /**
   * A tile of "Get more apps" (ADR 0866): the desk's download icon at its mark's corner, a group's
   * count under its name, and "get" in words for assistive technology.
   * @param {HTMLButtonElement} b
   * @param {HTMLElement} mark
   * @param {import("./get.js").GetTile} tile
   */
  const offer = (b, mark, tile) => {
    b.dataset.get = tile.get;
    if (tile.get === "browse") return;
    const toGet = doc.createElement("span");
    toGet.className = "to-get";
    const icon = doc.createElement("desk-icon");
    icon.setAttribute("name", "download");
    icon.setAttribute("size", "12");
    toGet.append(icon);
    mark.append(toGet);
    if (tile.get === "group") {
      const count = doc.createElement("span");
      count.className = "count";
      count.setAttribute("aria-hidden", "true");
      count.textContent = t("get.count", { count: tile.count ?? 0 });
      b.append(count);
      b.setAttribute("aria-label", t("get.group", { name: tile.name, count: tile.count ?? 0 }));
    } else {
      b.setAttribute("aria-label", t("get.label", { name: tile.name }));
    }
  };

  /**
   * One part of the grid: its title (what the apps are for) over its tiles. Found apps are one
   * part with no title.
   * @param {import("./launcher.js").Shown} part
   * @param {string | undefined} selected
   */
  const section = (part, selected) => {
    const box = doc.createElement("div");
    box.className = "part";
    box.dataset.kind = part.kind;
    box.setAttribute("role", "group");
    if (part.kind !== "found") {
      const title = doc.createElement("h3");
      title.id = `part-${part.kind}`;
      title.textContent = t(PART[part.kind]);
      box.setAttribute("aria-labelledby", title.id);
      box.append(title);
    }
    const grid = doc.createElement("div");
    grid.className = "grid";
    grid.append(...part.tiles.map((tile) => button(tile, selected, "all")));
    box.append(grid);
    return box;
  };

  return {
    /**
     * @param {{ recent: Tile[], parts: import("./launcher.js").Shown[],
     *   selected: string | undefined, typed: string, more?: boolean }} s
     */
    draw(s) {
      if (find.value !== s.typed) find.value = s.typed;
      recentGroup.hidden = s.recent.length === 0;
      recent.replaceChildren(...s.recent.map((t) => button(t, s.selected, "recent")));
      // An app in the Recent row is selected there, not a second time below.
      const below = s.recent.some((t) => t.id === s.selected) ? undefined : s.selected;
      const listed = s.parts.filter((part) => part.kind !== "get");
      all.replaceChildren(...listed.map((part) => section(part, below)));
      none.hidden = listed.some((part) => part.tiles.length > 0);
      // Over a list that could not be read, "no app has that name" would be wrong.
      allGroup.hidden = !none.hidden && !failed.hidden;
      // "Get more apps" stands last, with nothing typed, as a list of its own (ADR 0866).
      const offered = s.parts.find((part) => part.kind === "get")?.tiles ?? [];
      getGroup.hidden = offered.length === 0;
      get.replaceChildren(...offered.map((tile) => button(tile, below, "get")));
      // Some apps have no tile: the line that says a name finds them (ADR 0829).
      more.hidden = !s.more;
      const chosen = doc.querySelector('.tile[aria-selected="true"]');
      if (chosen) find.setAttribute("aria-activedescendant", chosen.id);
      else find.removeAttribute("aria-activedescendant");
      chosen?.scrollIntoView?.({ block: "nearest" });
    },
    status(/** @type {import("@endue-ai/ui").Status} */ said) {
      showStatus(status, said || t("hint"));
    },
    /**
     * Why the list is missing, with Try again; null hides it.
     * @param {{ title: string, error: unknown } | null} failure
     * @param {() => void} retry
     */
    failed(failure, retry) {
      showError(failed, failure && { ...failure, retry });
    },
    focus() {
      find.focus();
    },
    /** How many tiles a row of the grid holds now. */
    columns() {
      const grid = all.querySelector(".grid") ?? all;
      const tops = [...grid.children].map((c) => /** @type {HTMLElement} */ (c).offsetTop);
      const row = tops.filter((top) => top === tops[0]).length;
      return Math.max(1, row);
    },
    /**
     * The tile a step up or down lands on as laid out: the nearest one in the next row, across
     * the parts' titles. Undefined when nothing is laid out (no sizes), so the caller counts.
     * @param {string | undefined} from the selected app
     * @param {"up" | "down"} step
     */
    beside(from, step) {
      const tiles = /** @type {HTMLElement[]} */ ([...doc.querySelectorAll(".tile")]);
      const at = tiles.find(
        (b) => b.dataset.app === from && b.getAttribute("aria-selected") === "true",
      );
      const box = (/** @type {HTMLElement} */ b) => b.getBoundingClientRect();
      if (!at || box(at).height === 0) return undefined;
      const here = box(at);
      const rows = tiles
        .map((b) => ({ b, r: box(b) }))
        .filter(({ r }) => (step === "down" ? r.top > here.bottom - 1 : r.bottom < here.top + 1));
      if (rows.length === 0) return from;
      const edge =
        step === "down"
          ? Math.min(...rows.map(({ r }) => r.top))
          : Math.max(...rows.map(({ r }) => r.top));
      const row = rows.filter(({ r }) => Math.abs(r.top - edge) < 1);
      const mid = here.left + here.width / 2;
      row.sort(
        (a, b) =>
          Math.abs(a.r.left + a.r.width / 2 - mid) - Math.abs(b.r.left + b.r.width / 2 - mid),
      );
      return row[0]?.b.dataset.app;
    },
  };
}

// The launcher's DOM: the field, the Recent row and the grid in its parts.

/** Each part's title. */
const PART = {
  daily: "part.daily",
  other: "part.other",
};

/**
 * @typedef {import("./model.js").Tile} Tile
 * @param {Document} doc
 * @param {{ type(text: string): void, move(step: "left" | "right" | "up" | "down"): void,
 *   launch(id?: string): void, close(): void }} on
 * @param {import("./words.js").Say} t
 * @param {(name: string) => boolean} [hasIcon] whether the desk's icon set holds a name
 */
export function createView(doc, on, t, hasIcon = () => false) {
  const el = (/** @type {string} */ id) => /** @type {HTMLElement} */ (doc.getElementById(id));
  const find = /** @type {HTMLInputElement} */ (el("find"));
  const [recentGroup, recent, all, none, more, status, failed] = /** @type {any[]} */ (
    ["recent-group", "recent", "all", "none", "more", "status", "failed"].map(el)
  );
  /** @type {(() => void) | undefined} */
  let retry;
  el("retry").addEventListener("click", () => retry?.());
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
      // Enter on a button of its own (Try again) is that button's, not the selected tile's.
      const at = event.target;
      if (at instanceof HTMLButtonElement && !at.classList.contains("tile")) return;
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
    if (!at?.closest("button, input, label")) on.close();
  });

  /** @param {Tile} tile @param {string | undefined} selected @param {string} where */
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
    // The app's face: the icon it names, of the desk's set, or its letters when it names none.
    const face = doc.createElement("span");
    face.className = "face";
    face.setAttribute("aria-hidden", "true");
    if (tile.icon && hasIcon(tile.icon)) {
      const icon = doc.createElement("desk-icon");
      icon.setAttribute("name", tile.icon);
      icon.setAttribute("size", "20");
      face.append(icon);
    } else {
      face.textContent = tile.initial;
    }
    const name = doc.createElement("span");
    name.className = "name";
    name.textContent = tile.name;
    b.append(face, name);
    if (!tile.available) {
      const reason = doc.createElement("span");
      reason.className = "reason";
      reason.textContent = t("tile.cannot", { reason: tile.reason ?? t("reason.failed") });
      b.append(reason);
    }
    b.addEventListener("click", () => on.launch(tile.id));
    return b;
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
      all.replaceChildren(...s.parts.map((part) => section(part, below)));
      none.hidden = s.parts.some((part) => part.tiles.length > 0);
      // Some apps have no tile: the line that says a name finds them (ADR 0829).
      more.hidden = !s.more;
      const chosen = doc.querySelector('.tile[aria-selected="true"]');
      if (chosen) find.setAttribute("aria-activedescendant", chosen.id);
      else find.removeAttribute("aria-activedescendant");
      chosen?.scrollIntoView?.({ block: "nearest" });
    },
    status(/** @type {string} */ text) {
      status.textContent = text || t("hint");
    },
    /**
     * Why the list is missing, with Try again; null hides it.
     * @param {string | null} text
     * @param {() => void} [again]
     */
    failed(text, again) {
      failed.hidden = text === null;
      el("failed-text").textContent = text ?? "";
      retry = again;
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

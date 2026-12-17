// The launcher's DOM: the field, the Recent row and the grid of every app.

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
  const [recentGroup, recent, all, none, status, failed] = /** @type {any[]} */ (
    ["recent-group", "recent", "all", "none", "status", "failed"].map(el)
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

  return {
    /** @param {{ recent: Tile[], all: Tile[], selected: string | undefined, typed: string }} s */
    draw(s) {
      if (find.value !== s.typed) find.value = s.typed;
      recentGroup.hidden = s.recent.length === 0;
      recent.replaceChildren(...s.recent.map((t) => button(t, s.selected, "recent")));
      // An app in the Recent row is selected there, not a second time below.
      const below = s.recent.some((t) => t.id === s.selected) ? undefined : s.selected;
      all.replaceChildren(...s.all.map((t) => button(t, below, "all")));
      none.hidden = s.all.length > 0;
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
      const tops = [...all.children].map((c) => /** @type {HTMLElement} */ (c).offsetTop);
      const row = tops.filter((top) => top === tops[0]).length;
      return Math.max(1, row);
    },
  };
}

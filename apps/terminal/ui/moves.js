// The tabs' order and their dividers, as the person drags them: the tab set changes, the view follows.

/**
 * @param {{
 *   tabset: ReturnType<typeof import("./panes.js").createTabSet>,
 *   view: import("./types.js").View, changed(): void,
 * }} deps
 */
export function createMoves({ tabset, view, changed }) {
  /** Move the tab `id` is in to `index` among the tabs. */
  const move = (/** @type {string} */ id, /** @type {number} */ index) => {
    const tab = tabset.tabOf(id);
    const to = tab ? tabset.move(tab.id, index) : -1;
    if (!tab || to < 0) return;
    view.move(tab.id, to);
    changed();
  };

  /** A divider of `tab` dragged to `ratio` of its split, no pane smaller than `min` (layout.js). */
  const ratio = (
    /** @type {string} */ tab,
    /** @type {string} */ path,
    /** @type {number} */ value,
    /** @type {import("./layout.js").Min} */ min,
  ) => {
    const t = tabset.ratio(tab, path, value, min);
    if (!t) return;
    view.layout(t.id, t.layout);
    changed();
  };

  return { move, ratio };
}

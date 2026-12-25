// What did not work in the Drafts view, as the panels composer.js draws: one under the editor for the
// open draft, one over the list for the drafts in it. Each stays until the person puts it away, until
// what it says is over, or until something else goes wrong in the same place.

/**
 * @typedef {import("@endue-ai/ui").ErrorPanel} ErrorPanel
 * @typedef {"draft" | "list"} Place
 */

/** @param {() => void} redraw */
export function createTrouble(redraw) {
  /** @type {Record<Place, ErrorPanel | null>} */
  const shown = { draft: null, list: null };
  const clear = (/** @type {Place} */ place) => {
    shown[place] = null;
    redraw();
  };
  /**
   * Say `panel` at `place`. The answer takes it back, and does nothing once it is gone.
   * @param {Place} place
   * @param {ErrorPanel} panel
   */
  const say = (place, panel) => {
    const said = { dismiss: () => clear(place), ...panel };
    shown[place] = said;
    redraw();
    return () => {
      if (shown[place] === said) clear(place);
    };
  };
  return { shown, say, clear };
}

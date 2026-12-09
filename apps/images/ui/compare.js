// Compare's chooser: the other open images and the folder's, in a list beside the Compare button.
// Compare opens it with the focus in the list; Compare again, or Escape in the list or on the image,
// puts it away and ends a comparison, and the keys go back to the image (#162, draft 08 #18).

/**
 * @typedef {import("./images.js").ImagesState} ImagesState
 * @typedef {(action: string, ...args: unknown[]) => unknown} Act
 */

/**
 * @param {Document} doc
 * @param {{ act: Act, comparing(): boolean, stage: HTMLElement }} parts
 */
export function createChooser(doc, { act, comparing, stage }) {
  const byId = (/** @type {string} */ id) => /** @type {HTMLElement} */ (doc.getElementById(id));
  const button = byId("compare");
  const picker = byId("compare-pick");
  const pick = /** @type {HTMLSelectElement} */ (byId("compare-with"));
  const expanded = (/** @type {boolean} */ open) => {
    picker.hidden = !open;
    button.setAttribute("aria-expanded", String(open));
  };

  /** @type {ImagesState | undefined} */
  let offered;
  /** The choices, one for each image of the folder: only for a chooser in sight. */
  const fill = () => {
    if (picker.hidden) return;
    const first = /** @type {HTMLOptionElement} */ (pick.options[0]);
    pick.replaceChildren(
      first,
      ...(offered?.choices ?? []).map(({ path: value, name }) => {
        const option = doc.createElement("option");
        option.value = value;
        option.textContent = name;
        return option;
      }),
    );
    pick.value = offered?.partner?.path ?? "";
  };

  /** Put the chooser away and end a comparison; the image takes the keys again. */
  const leave = () => {
    expanded(false);
    act("compare", null);
    stage.focus();
  };
  button.addEventListener("click", () => {
    if (comparing() || !picker.hidden) return leave();
    expanded(true);
    fill();
    pick.focus();
  });
  pick.addEventListener("change", () => act("compare", pick.value || null));
  // This build draws no list for a select field (#156): Escape in it is the way out it always has.
  pick.addEventListener("keydown", (event) => {
    if (event.key !== "Escape") return;
    event.preventDefault();
    leave();
  });

  return {
    leave,
    /** Whether there is a chooser or a comparison to put away. */
    shown: () => comparing() || !picker.hidden,
    /** The choices, the image chosen, and no chooser while no image is open. */
    offer(/** @type {ImagesState} */ state) {
      offered = state;
      if (!comparing() && !state.image) expanded(false);
      fill();
    },
  };
}

import { Coded, Said } from "./words.js";

/** @typedef {import("./images.js").Entry} Entry */

/**
 * The comparison loaded for this pane. A later choice, or another primary image, wins the load.
 * @param {{ current(): Entry | undefined, held(path: string): Entry | undefined,
 *   load(buffer: string, path: string, ask: boolean): Promise<Entry>,
 *   render(): void, drop(entry: Entry | null): void, say(words: { toString(): string }): void }} parts
 */
export function createComparison({ current, held, load, render, drop, say }) {
  /** @type {Entry | null} */
  let partner = null;
  let request = 0;
  return {
    current: () => partner,
    async show(/** @type {string | null} */ path, ask = true) {
      const ticket = ++request;
      const before = partner;
      const base = current();
      if (path && (!base || path === base.path))
        throw new Coded("Choose another image to compare.", "error.compareSame");
      const next = path ? (held(path) ?? (await load("", path, ask))) : null;
      if (ticket !== request || current() !== base) {
        drop(next);
        throw new Coded(
          "The comparison changed while the image was opening.",
          "error.compareChanged",
        );
      }
      partner = next;
      render();
      drop(before);
      if (next) say(new Said("say.comparing", { name: next.name }, `Comparing with ${next.name}.`));
      return { path: next?.path ?? null };
    },
  };
}

// Her question answered on the island (`hud.js`, ADR 0920): while a question of hers waits in front
// and takes a yes or a no, two of the kit's buttons sit under it, "Allow" first; a send that counts
// down has only the one that stops it (ADR 0951). A press tells the
// shell which question it answered, so one that left the front meanwhile is answered by nothing;
// the desk types the answer for the person, as if they had said it.

/**
 * @typedef {{ id: string, yes?: string, no: string, code?: number }} Answers
 * @typedef {(cmd: string, args?: Record<string, unknown>) => void} Send
 */

/**
 * Mount the buttons of `doc`'s `#hud-reply`; the returned function draws them for a view's
 * `answers`, shown only while the island is down; `counting`, for a send that counts down.
 * @param {Document} doc
 * @param {Send} send
 * @param {string} label the group's name, for a screen reader
 * @returns {(answers: Answers | undefined, down: boolean, counting?: boolean) => void}
 */
export function mountReply(doc, send, label) {
  const row = /** @type {HTMLElement} */ (doc.getElementById("hud-reply"));
  const yes = /** @type {HTMLButtonElement} */ (doc.getElementById("hud-yes"));
  const no = /** @type {HTMLButtonElement} */ (doc.getElementById("hud-no"));
  /** @type {string | null} */
  let id = null;
  const press = (/** @type {boolean} */ on) => {
    if (id) send("hud_answer", { id, yes: on });
  };
  yes.addEventListener("click", () => press(true));
  no.addEventListener("click", () => press(false));
  row.setAttribute("aria-label", label);
  return (answers, down, counting = false) => {
    const shown = Boolean(answers?.id && (answers.yes || counting) && answers.no && down);
    row.hidden = !shown;
    id = shown && answers ? answers.id : null;
    yes.textContent = answers?.yes ?? "";
    yes.hidden = !answers?.yes;
    no.textContent = answers?.no ?? "";
  };
}

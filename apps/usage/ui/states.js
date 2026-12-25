// The page's states other than its content, on the kit: reading is a spinner above a sentence, no
// program and local agents off are empty states with their icon; a refusal and a failed read leave
// nothing to show, so they are the kit's error page: what failed, why, how to fix it, the button that
// asks again, and the core's own words folded away in its details.
import { el } from "./dom.js";

/**
 * @typedef {import("./app.js").Status} Status
 * @typedef {import("./app.js").Failure} Failure
 */

/** The icon of each empty state but reading, and of each failure. */
const ICONS = /** @type {Record<string, string>} */ ({
  none: "terminal",
  off: "plug",
  denied: "lock",
  failed: "alert",
});

/**
 * @param {Document} doc
 * @param {{ say: import("./words.js").Words, again: () => void }} deps `again` asks for the grants
 *   once more and reads again
 */
export function createStates(doc, { say, again }) {
  const { t } = say;
  const find = (/** @type {string} */ id) => /** @type {HTMLElement} */ (doc.getElementById(id));
  const [empty, failure] = [find("state"), find("failure")];
  const part = (/** @type {HTMLElement} */ box, /** @type {string} */ selector) =>
    /** @type {HTMLElement} */ (box.querySelector(selector));
  part(failure, ".desk-error-actions button").addEventListener("click", again);
  const details = /** @type {HTMLDetailsElement} */ (part(failure, ".desk-error-details"));

  /** @param {Status} status */
  function drawEmpty(status) {
    const reading = status === "loading";
    part(empty, ".desk-spinner").hidden = !reading;
    const icon = part(empty, "desk-icon");
    icon.hidden = reading;
    if (!reading) icon.setAttribute("name", ICONS[status] ?? "info");
    part(empty, ".desk-empty-title").textContent = t(`state.${status}.title`);
    part(empty, ".body").textContent = t(`state.${status}.body`);
  }

  /** @param {"denied" | "failed"} status @param {Failure | undefined} failed */
  function drawFailure(status, failed) {
    if (status === "denied") failure.setAttribute("data-tone", "attention");
    else failure.removeAttribute("data-tone");
    part(failure, ".desk-error-icon").setAttribute("name", ICONS[status] ?? "alert");
    part(failure, ".desk-error-title").textContent = t(`state.${status}.title`);
    part(failure, ".desk-error-cause").textContent = t(`state.${status}.cause`);
    part(failure, ".desk-error-fix").textContent = t(`state.${status}.fix`);
    const facts = [
      failed?.code && ["state.code", el(doc, "code", {}, failed.code)],
      failed && ["state.time", say.time(failed.at)],
      failed?.message && ["state.message", failed.message],
    ].filter((one) => Array.isArray(one));
    details.hidden = status !== "failed" || facts.length === 0;
    part(details, ".desk-facts").replaceChildren(
      ...facts.map(([id, value]) =>
        el(doc, "div", { class: "desk-fact" }, el(doc, "dt", {}, t(id)), el(doc, "dd", {}, value)),
      ),
    );
  }

  return {
    /**
     * Show the state, or nothing when the page shows its content.
     * @param {Status} status @param {Failure | undefined} failed
     */
    draw(status, failed) {
      const failing = status === "denied" || status === "failed";
      empty.hidden = status === "ready" || failing;
      failure.hidden = !failing;
      if (status === "ready") return;
      if (failing) drawFailure(status, failed);
      else drawEmpty(status);
    },
  };
}

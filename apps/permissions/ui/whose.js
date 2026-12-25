// Whose question it is, and whose grants: a caller's mark (ADR 0944) beside their name, with what
// they are and their id in quieter words, so an app cannot pass for another by its name or its mark.
import { appMark } from "@endue-ai/ui";

/** @typedef {import("./describe.js").Caller} Caller */

const about = (/** @type {Caller} */ { kind, id }) => `${kind} · ${id}`;

/**
 * Puts whose question it is at the head of `box`; the title is the question's own.
 * @param {HTMLElement} box
 * @param {Caller} caller
 */
export function headQuestion(box, caller) {
  const head = /** @type {HTMLElement} */ (box.querySelector(".question-head"));
  head.querySelector(".desk-app-mark")?.remove();
  head.prepend(appMark(caller.face, "md", undefined, box.ownerDocument));
  /** @type {HTMLElement} */ (head.querySelector(".kind")).textContent = about(caller);
}

/**
 * The heading over a caller's grants, `id` its own for the section it labels.
 * @param {Document} doc
 * @param {string} level "h2", or "h3" under Agents
 * @param {string} id
 * @param {Caller} caller
 */
export function callerHeading(doc, level, id, caller) {
  const heading = doc.createElement(level);
  heading.id = id;
  const name = doc.createElement("span");
  name.className = "name";
  const kind = doc.createElement("span");
  kind.className = "kind";
  kind.textContent = about(caller);
  name.append(caller.name, " ", kind);
  heading.append(appMark(caller.face, "sm", undefined, doc), name);
  return heading;
}

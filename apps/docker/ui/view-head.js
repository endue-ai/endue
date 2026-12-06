// The state sentence at the end of the tab row (AW-02): what the app talks to, in words, where a
// heading, a dot, a version string and a badge used to take a row of their own. The window's title
// bar already says Docker. Docker Desktop's version stays on the overview's engine card, and why the
// engine does not answer stays in the alert under the row.

import { el } from "./dom.js";

/** @typedef {import("./engine.js").Header} Header */

export const CHECKING = "Checking Docker…";
export const NOT_ANSWERING = "Docker is not answering";
/** What the context word says when hovered; `c` on the overview switches it. */
export const CONTEXT_TITLE = "The Docker context every call uses (c switches)";

/**
 * The sentence in its parts: words before the context, the context (its own element, with a
 * title), words after it, and whether "· live" follows (the engine's events are followed).
 * @param {Header | undefined} header Undefined before the first read has said anything.
 */
export function headOf(header) {
  if (header?.problem) return { lead: NOT_ANSWERING, context: "", rest: "", live: false };
  if (!header?.engine) return { lead: CHECKING, context: "", rest: "", live: false };
  return {
    lead: header.context ? "Running on " : "Running",
    context: header.context,
    rest: ` · ${header.engine}`,
    live: header.live,
  };
}

/** The sentence as one line of text. @param {Header | undefined} header */
export function headSentence(header) {
  const { lead, context, rest, live } = headOf(header);
  return `${lead}${context}${rest}${live ? " · live" : ""}`;
}

/**
 * Draw the sentence into `p`, which starts out saying the engine is being checked.
 * @param {Document} doc
 * @param {HTMLElement} p
 */
export function createHead(doc, p) {
  const lead = el(doc, "span");
  const context = el(doc, "span", { id: "context", class: "context", title: CONTEXT_TITLE });
  const rest = el(doc, "span");
  const live = el(doc, "span", { id: "live", title: "Following the engine's events" });
  p.replaceChildren(lead, context, rest, live);

  const draw = (/** @type {Header | undefined} */ header) => {
    const said = headOf(header);
    lead.textContent = said.lead;
    context.textContent = said.context;
    context.hidden = said.context === "";
    rest.textContent = said.rest;
    live.textContent = said.live ? " · live" : "";
    live.hidden = !said.live;
  };
  draw(undefined);
  return { draw };
}

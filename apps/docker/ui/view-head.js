// The state sentence at the end of the tab row (AW-02): what the app talks to, in words, where a
// heading, a dot, a version string and a badge used to take a row of their own. The window's title
// bar already says Docker. Docker Desktop's version stays on the overview's engine card, and why the
// engine does not answer stays in the alert under the row.

import { el } from "./dom.js";
import { t } from "./words.js";

/** @typedef {import("./engine.js").Header} Header */

/** Stands where the context goes in the sentence, so the context can be its own element. */
const HERE = "\u0001";

/**
 * The sentence in its parts: words before the context, the context (its own element, with a
 * title), words after it, and whether "· live" follows (the engine's events are followed).
 * @param {Header | undefined} header Undefined before the first read has said anything.
 */
export function headOf(header) {
  if (header?.problem) return { lead: t("head.notAnswering"), context: "", rest: "", live: false };
  if (!header?.engine) return { lead: t("head.checking"), context: "", rest: "", live: false };
  const sentence = t(header.context ? "head.runningOn" : "head.running", {
    context: HERE,
    engine: header.engine,
  });
  const [lead = "", rest = ""] = sentence.split(HERE);
  return { lead, context: header.context, rest, live: header.live };
}

/** The sentence as one line of text. @param {Header | undefined} header */
export function headSentence(header) {
  const { lead, context, rest, live } = headOf(header);
  return `${lead}${context}${rest}${live ? ` ${t("head.live")}` : ""}`;
}

/**
 * Draw the sentence into `p`, which starts out saying the engine is being checked.
 * @param {Document} doc
 * @param {HTMLElement} p
 */
export function createHead(doc, p) {
  const lead = el(doc, "span");
  const context = el(doc, "span", { id: "context", class: "context" });
  const rest = el(doc, "span");
  const live = el(doc, "span", { id: "live" });
  p.replaceChildren(lead, context, rest, live);
  /** @type {Header | undefined} */
  let last;

  const draw = (/** @type {Header | undefined} */ header) => {
    last = header;
    const said = headOf(header);
    lead.textContent = said.lead;
    context.textContent = said.context;
    context.setAttribute("title", t("head.contextTitle"));
    context.hidden = said.context === "";
    rest.textContent = said.rest;
    live.textContent = said.live ? ` ${t("head.live")}` : "";
    live.setAttribute("title", t("head.liveTitle"));
    live.hidden = !said.live;
  };
  draw(undefined);
  return { draw, /** The same header, in the desk's language now. */ relabel: () => draw(last) };
}

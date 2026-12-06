// The Agents view's two kinds of row: an installed program as a card (its version, how it is kept
// read-only, what went wrong, Chat) and a program that is not installed as one line (its name, its
// vendor and the command that installs it, with Copy) above where the app looked for it.

import { whereLooked } from "./detect.js";
import { badge, button, el } from "./dom.js";

/**
 * @typedef {import("./dom.js").Act} Act
 * @typedef {import("./detect.js").Status} Status
 * @typedef {import("./model.js").ViewModel} ViewModel
 */

const GUARDS = {
  flag: "Kept read-only by a flag",
  default: "Read-only by its own default",
  none: "Not held read-only",
};

/** An option of the list: the cursor's row is the one selected and the one Tab reaches. */
const option = (/** @type {Status} */ agent, /** @type {boolean} */ selected) => ({
  role: "option",
  id: `agent-${agent.id}`,
  "data-agent": agent.id,
  "aria-selected": String(selected),
  tabindex: selected ? "0" : "-1",
});

/**
 * An installed program (ready, failing or not allowed), or one still being looked for.
 * @param {Document} doc
 * @param {Act} act
 * @param {Status} a
 * @param {ViewModel["access"]} access
 * @param {boolean} selected
 */
export function agentCard(doc, act, a, access, selected) {
  return el(
    doc,
    "div",
    { class: `agent ${a.state}`, ...option(a, selected) },
    el(doc, "div", { class: "agent-head" }, el(doc, "strong", {}, a.name), badge(doc, a.state)),
    el(
      doc,
      "p",
      { class: "facts" },
      el(doc, "span", { class: "vendor" }, a.vendor),
      el(doc, "code", {}, a.command),
      a.version ? el(doc, "span", { class: "version" }, a.version) : undefined,
    ),
    a.state === "ready"
      ? el(
          doc,
          "p",
          { class: `guard ${access === "read-only" ? a.guard : "agent"}` },
          access === "read-only"
            ? `${GUARDS[a.guard]}. ${a.guardNote}`
            : "Runs with its own permission settings: Settings › Local agents › Access is agent.",
        )
      : undefined,
    a.problem ? el(doc, "p", { class: "problem" }, a.problem) : undefined,
    a.state === "ready"
      ? el(
          doc,
          "p",
          { class: "actions" },
          button(doc, "Chat", act, "useAgent", [a.id]),
          a.resumes ? el(doc, "span", { class: "note" }, "Resumes its sessions") : undefined,
        )
      : undefined,
  );
}

/**
 * A program that is not installed: one line with the command cut at its end (the whole of it in
 * the title) and Copy, then where the app looked for it.
 * @param {Document} doc
 * @param {Status} a
 * @param {boolean} selected
 * @param {boolean} copied Whether Copy has just put this command on the clipboard.
 * @param {(agent: Status) => void} copy
 */
export function installRow(doc, a, selected, copied, copy) {
  const copyButton = el(
    doc,
    "button",
    { type: "button", class: "desk-btn desk-btn-quiet", "data-copy": a.id },
    copied ? "Copied" : "Copy",
  );
  copyButton.addEventListener("click", (event) => {
    event.stopPropagation();
    copy(a);
  });
  return el(
    doc,
    "div",
    { class: "install-row", ...option(a, selected) },
    el(
      doc,
      "div",
      { class: "install-text" },
      el(
        doc,
        "p",
        { class: "install-line" },
        el(doc, "strong", {}, a.name),
        el(doc, "span", { class: "vendor" }, a.vendor),
        el(doc, "code", { title: a.install }, a.install),
      ),
      a.looked.length > 0
        ? el(
            doc,
            "p",
            { class: "looked", title: a.looked.join("\n") },
            `${whereLooked(a)}: `,
            a.looked.join(", "),
          )
        : undefined,
    ),
    copyButton,
  );
}

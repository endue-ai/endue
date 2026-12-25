// The rows of the list the person opens: a caller's grants under its heading, each with Revoke, and
// this session's refusals, each with Allow.
import { makers } from "./dom.js";
import { callerHeading } from "./whose.js";

/**
 * @typedef {import("./model.js").GrantGroup} GrantGroup
 * @typedef {import("./model.js").GrantItem} GrantItem
 * @typedef {import("./refusals.js").RefusalItem} RefusalItem
 */

/**
 * @param {Document} doc
 * @param {import("./words.js").Say} t
 * @param {{ revoke(grantId: string): unknown, allow(key: string): unknown }} actions
 */
export function listRows(doc, t, actions) {
  const { el, warning } = makers(doc, t);

  const row = (/** @type {GrantItem} */ item) => {
    const what = el(
      "p",
      { className: "what" },
      el("span", { className: "permission" }, item.permission),
    );
    if (item.scope) what.append(" ", el("code", { className: "scope" }, item.scope));
    const revoke = el("button", {
      type: "button",
      className: "desk-btn desk-btn-quiet revoke",
      textContent: t("grant.revoke"),
    });
    revoke.setAttribute("aria-label", item.revokeLabel);
    revoke.addEventListener("click", () => actions.revoke(item.grantId));
    const text = el("div", { className: "desk-list-text" }, what);
    text.append(
      el("p", { className: "duration" }, t("grant.duration", { duration: item.duration })),
    );
    if (item.warning) text.append(warning(item.warning));
    return el("li", { className: "desk-list-row grant" }, text, revoke);
  };

  /** A caller's grants under its heading: h2 for apps and the desk, h3 under Agents. */
  const group = (/** @type {GrantGroup} */ entry, /** @type {number} */ index, level = "h2") => {
    const id = `caller-${level}-${index}`;
    const section = el(
      "section",
      { className: "caller" },
      callerHeading(doc, level, id, entry.caller),
      el("ul", { className: "desk-list" }, ...entry.grants.map(row)),
    );
    section.setAttribute("aria-labelledby", id);
    return section;
  };

  /** A refusal of this session, with the button that takes it back. */
  const refusal = (/** @type {RefusalItem} */ item) => {
    const what = el(
      "p",
      { className: "what" },
      el("span", { className: "permission" }, item.permission),
    );
    if (item.scope) what.append(" ", el("code", { className: "scope" }, item.scope));
    const allow = el("button", {
      type: "button",
      className: "desk-btn desk-btn-quiet allow",
      textContent: t("refusal.allow"),
    });
    allow.setAttribute("aria-label", item.allowLabel);
    allow.addEventListener("click", () => actions.allow(item.key));
    const who = el("p", { className: "who" }, item.caller.name, " ");
    who.append(el("span", { className: "kind" }, `${item.caller.kind} · ${item.caller.id}`));
    const text = el("div", { className: "desk-list-text" }, who, what);
    text.append(el("p", { className: "duration" }, t("asked", { duration: item.duration })));
    return el("li", { className: "desk-list-row refusal" }, text, allow);
  };

  return { group, refusal };
}

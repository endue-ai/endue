// The review of an app Eris made (ADR 0949): one prompt for everything it declares, answered once.
// Each permission says whether it is new since the version the person last allowed; the hosts where
// what it reads can go are said in a sentence; and an app that reaches outside lists its commands,
// each one that only reads or one that waits for the person when an agent runs it. Don't allow is
// the default (the view focuses it), and it is no refusal to take back here: Settings › Apps shows
// the review again.

import { describePermission } from "./describe.js";

/**
 * @typedef {import("@endue-ai/bridge").AppReview} AppReview
 * @typedef {{ permission: string, scope: string, fresh: boolean }} ReviewItem
 * @typedef {{ title: string, readOnly: boolean }} ReviewCommand
 * @typedef {{ lead: string, items: ReviewItem[], hosts: string | null,
 *   commands: ReviewCommand[] }} AppReviewModel
 */

/**
 * @param {AppReview} review
 * @param {import("./words.js").Say} t
 * @returns {AppReviewModel}
 */
export function appReviewModel(review, t) {
  return {
    lead: t("appReview.lead"),
    items: review.permissions.map(({ permission, new: fresh }) => {
      const { label, scope } = describePermission(permission, t);
      return { permission: label, scope, fresh };
    }),
    hosts: review.hosts?.length ? t("appReview.hosts", { hosts: review.hosts.join(", ") }) : null,
    commands: (review.commands ?? []).map(({ title, readOnly }) => ({ title, readOnly })),
  };
}

/**
 * Draw `model` into `box`, the prompt's review area.
 * @param {HTMLElement} box
 * @param {AppReviewModel | undefined} model
 * @param {import("./words.js").Say} t
 */
export function drawAppReview(box, model, t) {
  box.hidden = !model;
  if (!model) {
    box.replaceChildren();
    return;
  }
  const doc = box.ownerDocument;
  const make = (/** @type {string} */ tag, /** @type {string} */ className, text = "") => {
    const node = doc.createElement(tag);
    if (className) node.className = className;
    if (text) node.textContent = text;
    return node;
  };
  const items = model.items.map((item) => {
    const row = make("li", "");
    row.append(make("strong", "", item.permission));
    if (item.scope) row.append(" ", make("code", "scope", item.scope));
    const badge = item.fresh ? t("appReview.new") : t("appReview.before");
    row.append(" ", make("span", item.fresh ? "desk-badge" : "kind", badge));
    return row;
  });
  const list = make("ul", "review-list");
  list.append(...items);
  const parts = [make("p", "", model.lead), list];
  if (model.hosts) parts.push(make("p", "", model.hosts));
  if (model.commands.length) {
    const commands = make("ul", "review-list");
    commands.append(
      ...model.commands.map((command) => {
        const row = make("li", "");
        const how = command.readOnly ? t("appReview.readOnly") : t("appReview.waits");
        row.append(make("strong", "", command.title), " ", make("span", "kind", how));
        return row;
      }),
    );
    parts.push(make("p", "kind", t("appReview.commands")), commands);
  }
  box.replaceChildren(...parts);
}

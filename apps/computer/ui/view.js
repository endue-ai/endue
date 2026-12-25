// The Computer page: while an agent acts, a banner with Stop; the OS permissions, each with why it
// is asked, Ask and Open System Settings; the stop, with Resume; the one window Eris is kept to; the
// apps she may operate, chosen by name with their icons (`apps-view.js`); what was done lately, each
// with its app's icon and a run of the same act as one row; the check of all she needs; how long acts
// take; and how they went in each app. Native controls with the base sheet's kit classes (desk-btn,
// desk-field), so the design system in force draws them. Text is set as text.

import { appLead, createAppsView } from "./apps-view.js";
import { worded } from "./check.js";
import { createOnlyView } from "./only.js";
import { grouped, rowText } from "./recent.js";
import { tallyRows } from "./tally.js";
import { timeRows } from "./times.js";

/**
 * @typedef {import("./page.js").Shown} Shown
 * @typedef {import("./page.js").OsPermission} OsPermission
 * @typedef {{ ask(p: OsPermission): void, openSettings(p: OsPermission): void, stop(): void,
 *   resume(): void, refresh(): void, keepTo(window?: number): void, check(): void }
 *   & import("./apps-view.js").AppActions} Actions
 */

/**
 * @param {Document} doc
 * @param {Actions} actions
 * @param {import("./words.js").Say} t
 * @param {() => string} [language]  the desk's, for the way times are written
 */
export function createView(doc, actions, t, language = () => "en") {
  const pick = (/** @type {string} */ id) => /** @type {HTMLElement} */ (doc.getElementById(id));
  const banner = pick("live");
  const permissions = pick("permissions");
  const message = pick("message");
  const stopped = pick("stopped");
  const recent = pick("recent");
  const status = pick("status");
  const check = /** @type {HTMLButtonElement} */ (pick("check"));
  const typed = /** @type {HTMLInputElement} */ (pick("check-field"));
  const showOnly = createOnlyView(doc, (window) => actions.keepTo(window), t);

  /** @param {string} tag @param {Record<string, any>} props @param {...(Node | null)} children */
  const el = (tag, props = {}, ...children) => {
    const node = doc.createElement(tag);
    for (const [key, value] of Object.entries(props)) {
      if (key === "text") node.textContent = value;
      else if (key.startsWith("on")) node.addEventListener(key.slice(2), value);
      else if (value !== undefined && value !== false)
        node.setAttribute(key, value === true ? "" : value);
    }
    node.append(...children.filter((c) => c !== null));
    return node;
  };
  const button = (/** @type {string} */ label, /** @type {() => void} */ onclick, extra = {}) =>
    el("button", { type: "button", class: "desk-btn", text: label, onclick, ...extra });
  const showApps = createAppsView(doc, actions, t, el);
  /** @param {{ name: string, count: string, detail: string }} row @param {Node | null} [lead] */
  const counted = ({ name, count, detail }, lead = null) =>
    el(
      "li",
      { class: "desk-list-row" },
      lead,
      el(
        "div",
        { class: "desk-list-text" },
        el("div", { class: "desk-list-title", text: name }),
        el("p", { class: "desk-list-desc", text: detail }),
      ),
      el("span", { class: "desk-list-meta", text: count }),
    );

  pick("live-stop").addEventListener("click", () => actions.stop());
  pick("stop").addEventListener("click", () => actions.stop());
  pick("resume").addEventListener("click", () => actions.resume());
  pick("refresh").addEventListener("click", () => actions.refresh());
  check.addEventListener("click", () => actions.check());

  return {
    /** @param {Shown} shown */
    show(shown) {
      banner.hidden = !shown.banner.visible || shown.banner.stopped;
      pick("live-title").textContent = shown.banner.title;
      pick("live-detail").textContent = shown.banner.detail;
      message.textContent = shown.message;
      // Which app macOS asks about matters only while it has not allowed everything.
      message.hidden = shown.state === "ready" && shown.permissions.every((p) => p.granted);
      permissions.replaceChildren(
        ...shown.permissions.map((p) =>
          el(
            "li",
            { class: "desk-list-row permission", "data-granted": String(p.granted) },
            el(
              "div",
              { class: "desk-list-text" },
              el("div", { class: "desk-list-title", text: p.label }),
              el("p", { class: "desk-list-desc", text: p.why }),
              p.note ? el("p", { class: "desk-list-desc note", text: p.note }) : null,
            ),
            el("span", {
              class: "desk-list-meta state",
              text: t(p.granted ? "perm.allowed" : "perm.notYet"),
            }),
            p.granted ? null : button(t("perm.ask"), () => actions.ask(p.id)),
            button(t("perm.open"), () => actions.openSettings(p.id)),
          ),
        ),
      );
      permissions.hidden = shown.state !== "ready";
      stopped.dataset.stopped = String(shown.stopped);
      pick("stopped-text").textContent = shown.stopped ? t("stopped.on") : t("stopped.off");
      pick("stop").hidden = shown.stopped || shown.state !== "ready";
      pick("resume").hidden = !shown.stopped;
      showApps.show(shown);
      recent.replaceChildren(
        ...grouped(shown.recent).map((row) => {
          const failed = row.state === "failed";
          const icon = row.app && !failed ? shown.icon(row.app) : undefined;
          const more = [
            row.count > 1 ? t("times.count", { count: row.count }) : "",
            failed ? t("recent.failed") : "",
          ].filter(Boolean);
          return el(
            "li",
            { class: `desk-timeline-row ${failed ? "is-failed" : "is-done"}` },
            el(
              "span",
              { class: "desk-timeline-mark", "aria-hidden": "true" },
              icon
                ? el("img", { class: "app-icon", src: icon.src, alt: "" })
                : el("desk-icon", { name: failed ? "alert" : "check", size: "16" }),
            ),
            el(
              "div",
              { class: "desk-timeline-text" },
              el("p", { text: rowText(row, t) }),
              more.length ? el("p", { class: "desk-timeline-sub", text: more.join(" · ") }) : null,
            ),
            el("span", { class: "desk-timeline-time", text: row.when }),
          );
        }),
      );
      pick("recent-none").hidden = shown.recent.length > 0;
      showOnly(shown);
      pick("checking").hidden = shown.state !== "ready";
      check.disabled = shown.checking || shown.stopped;
      pick("checks").replaceChildren(
        ...shown.checks.map((item) => {
          const { name, detail, state, took } = worded(item, t, language());
          return el(
            "li",
            { class: "desk-list-row", "data-ok": String(item.ok) },
            el(
              "div",
              { class: "desk-list-text" },
              el("div", { class: "desk-list-title", text: name }),
              detail ? el("p", { class: "desk-list-desc", text: detail }) : null,
            ),
            el("span", { class: "desk-list-meta state", text: state }),
            el("span", { class: "desk-list-meta", text: took }),
          );
        }),
      );
      pick("timing").hidden = shown.state !== "ready";
      pick("times").replaceChildren(
        ...(shown.times.length
          ? timeRows(shown.times, t, language()).map((row) => counted(row))
          : [el("li", { class: "desk-list-row hint", text: t("times.empty") })]),
      );
      pick("tallying").hidden = shown.state !== "ready" || !shown.tally.length;
      pick("tally").replaceChildren(
        ...tallyRows(shown.tally, t, language()).map((row) =>
          counted(row, appLead(el, shown.icon(row.name))),
        ),
      );
    },
    /** Where the check types: there and holding the keys, or not to be typed into. */
    field: {
      show() {
        typed.hidden = false;
        typed.value = "";
        typed.focus();
        return doc.hasFocus() && doc.activeElement === typed;
      },
      read: () => typed.value,
      hide() {
        typed.hidden = true;
        typed.value = "";
        check.focus();
      },
    },
    /** @param {string} text */
    status(text) {
      status.textContent = text;
    },
  };
}

// The Computer page: while an agent acts, a banner with Stop; the OS permissions, each with why it
// is asked, Ask and Open System Settings; the stop, with Resume; the apps Eris may operate, with
// Add and Remove; and what was done lately. Native controls with the base sheet's kit classes
// (desk-btn, desk-field), so the design system in force draws them. Text is set as text.

import { actText } from "./acts.js";

/**
 * @typedef {import("./page.js").Shown} Shown
 * @typedef {import("./page.js").OsPermission} OsPermission
 * @typedef {{ ask(p: OsPermission): void, openSettings(p: OsPermission): void, stop(): void,
 *   resume(): void, addApp(id: string): void, removeApp(id: string): void, refresh(): void }} Actions
 */

/**
 * @param {Document} doc
 * @param {Actions} actions
 * @param {import("./words.js").Say} t
 */
export function createView(doc, actions, t) {
  const pick = (/** @type {string} */ id) => /** @type {HTMLElement} */ (doc.getElementById(id));
  const banner = pick("live");
  const permissions = pick("permissions");
  const message = pick("message");
  const stopped = pick("stopped");
  const apps = pick("apps");
  const recent = pick("recent");
  const status = pick("status");
  const field = /** @type {HTMLInputElement} */ (pick("new-app"));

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

  pick("live-stop").addEventListener("click", () => actions.stop());
  pick("stop").addEventListener("click", () => actions.stop());
  pick("resume").addEventListener("click", () => actions.resume());
  pick("refresh").addEventListener("click", () => actions.refresh());
  pick("app-form").addEventListener("submit", (event) => {
    event.preventDefault();
    actions.addApp(field.value);
    field.value = "";
  });

  return {
    /** @param {Shown} shown */
    show(shown) {
      banner.hidden = !shown.banner.visible || shown.banner.stopped;
      pick("live-title").textContent = shown.banner.title;
      pick("live-detail").textContent = shown.banner.detail;
      message.textContent = shown.message;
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
      apps.replaceChildren(
        ...(shown.apps.length
          ? shown.apps.map((id) =>
              el(
                "li",
                { class: "desk-list-row" },
                el("code", { class: "desk-list-text", text: id }),
                button(t("apps.remove"), () => actions.removeApp(id), {
                  "aria-label": t("apps.removeLabel", { id }),
                }),
              ),
            )
          : [el("li", { class: "desk-list-row", text: t("apps.every") })]),
      );
      recent.replaceChildren(
        ...(shown.recent.length
          ? shown.recent.map(({ when, who, app, state, ...row }) => {
              const what = actText(row.what, t);
              return el(
                "li",
                { class: "desk-list-row", "data-state": state },
                el("span", {
                  class: "desk-list-text",
                  text: app
                    ? t("recent.rowIn", { who, what, app })
                    : t("recent.row", { who, what }),
                }),
                state === "failed"
                  ? el("span", { class: "desk-list-meta state", text: t("recent.failed") })
                  : null,
                el("span", { class: "desk-list-meta", text: when }),
              );
            })
          : [el("li", { class: "desk-list-row hint", text: t("recent.empty") })]),
      );
    },
    /** @param {string} text */
    status(text) {
      status.textContent = text;
    },
  };
}

// The apps Eris may operate, on the Computer page (ADR 0924): those chosen, each with its icon and
// the name the person sees; the field that finds more by name; and the apps it offers (with no
// words, the apps running now), each added with one press, or the first with Return. Escape empties
// the field.

/** How long typing rests before the apps are looked for. */
export const REST = 150;

/**
 * @typedef {import("./page.js").Shown} Shown
 * @typedef {import("./icons.js").Icon} Icon
 * @typedef {(tag: string, props?: Record<string, any>, ...children: (Node | null)[]) => HTMLElement} El
 * @typedef {{ find(words: string): void, close(): void, addApp(id: string): void,
 *   removeApp(id: string): void }} AppActions
 */

/** An app's icon at the start of a row, or the page's own mark where none came. */
export const appLead = (/** @type {El} */ el, /** @type {Icon | undefined} */ icon) =>
  el(
    "span",
    { class: "desk-list-lead", "aria-hidden": "true" },
    icon
      ? el("img", { class: "app-icon", src: icon.src, alt: "" })
      : el("desk-icon", { name: "monitor" }),
  );

/**
 * @param {Document} doc
 * @param {AppActions} actions
 * @param {import("./words.js").Say} t
 * @param {El} el
 */
export function createAppsView(doc, actions, t, el) {
  const pick = (/** @type {string} */ id) => /** @type {HTMLElement} */ (doc.getElementById(id));
  const section = pick("choosing");
  const apps = pick("apps");
  const field = /** @type {HTMLInputElement} */ (pick("new-app"));
  const title = pick("offered-title");
  const list = pick("offered");
  /** @type {Shown | undefined} */
  let last;
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let resting;
  const button = (/** @type {string} */ label, /** @type {() => void} */ onclick, extra = {}) =>
    el("button", { type: "button", class: "desk-btn", text: label, onclick, ...extra });

  field.addEventListener("input", () => {
    clearTimeout(resting);
    resting = setTimeout(() => actions.find(field.value), REST);
  });
  field.addEventListener("focus", () => {
    if (!last?.offered.length) actions.find(field.value);
  });
  field.addEventListener("keydown", (event) => {
    if (event.key !== "Escape") return;
    field.value = "";
    actions.close();
  });
  section.addEventListener("focusout", (event) => {
    const into = /** @type {Node | null} */ (event.relatedTarget);
    if (!field.value.trim() && !(into && section.contains(into))) actions.close();
  });
  pick("app-form").addEventListener("submit", (event) => {
    event.preventDefault();
    clearTimeout(resting);
    const first = last?.words === field.value ? last.offered[0] : undefined;
    actions.addApp(first?.bundleId ?? field.value);
  });

  return {
    /** @param {Shown} shown */
    show(shown) {
      last = shown;
      apps.replaceChildren(
        ...(shown.apps.length
          ? shown.apps.map((id) => {
              const icon = shown.icon(id);
              const name = icon?.name ?? id;
              return el(
                "li",
                { class: "desk-list-row" },
                appLead(el, icon),
                el(
                  "div",
                  { class: "desk-list-text" },
                  el("div", { class: "desk-list-title", text: name }),
                  icon ? el("p", { class: "desk-list-desc", text: id }) : null,
                ),
                button(t("apps.remove"), () => actions.removeApp(id), {
                  "aria-label": t("apps.removeLabel", { id: name }),
                }),
              );
            })
          : [el("li", { class: "desk-list-row hint", text: t("apps.every") })]),
      );
      const words = shown.words.trim();
      const open = shown.offered.length > 0 || words !== "";
      list.hidden = shown.offered.length === 0;
      title.hidden = !open;
      title.textContent = shown.offered.length
        ? words
          ? t("apps.found", { count: shown.offered.length })
          : t("apps.runningNow")
        : t("apps.none", { app: words });
      list.replaceChildren(
        ...shown.offered.map((app) =>
          el(
            "li",
            { class: "desk-list-row" },
            appLead(el, shown.icon(app.bundleId)),
            el(
              "div",
              { class: "desk-list-text" },
              el("div", { class: "desk-list-title", text: app.name }),
              app.running && words
                ? el("p", { class: "desk-list-desc", text: t("apps.running") })
                : null,
            ),
            button(t("apps.add"), () => actions.addApp(app.bundleId), {
              "aria-label": t("apps.addLabel", { app: app.name }),
            }),
          ),
        ),
      );
    },
  };
}

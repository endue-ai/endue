// The page: the bar (title, counts, Open Local agents, Refresh, New agent, Back), what each source
// says when it has nothing to show (signed out, offline, …), the Home's two tabs, and the three
// pages (Home, Studio, New agent), each drawn by its own view. Escape steps back one level; /
// searches.

import { errorPanel, productText, showStatus } from "@endue-ai/ui";
import { el } from "./dom.js";
import { language, t } from "./say.js";
import { createChatView } from "./view-chat.js";
import { createCreateView } from "./view-create.js";
import { createHomeView } from "./view-home.js";
import { createStudioView } from "./view-studio.js";

/**
 * @typedef {import("./app.js").Shown} Shown
 * @typedef {import("./view-home.js").HomeActions & import("./view-studio.js").StudioViewActions & {
 *   home(tab: "agents" | "activity"): void, back(): void, refresh(): void, signIn(): void,
 *   openPair(): void,
 *   chat: import("./view-chat.js").ChatViewActions,
 *   flow: Omit<import("./view-create.js").CreateViewActions, "signIn" | "catalogPage" | "goal">,
 *   goal: import("./view-goal.js").GoalViewActions,
 *   catalogPage(): void }} Actions
 */

const TITLES = { home: "title", studio: "page.studio", create: "page.create" };

/**
 * @param {Document} doc
 * @param {Actions} actions
 */
export function createView(doc, actions) {
  const pick = (/** @type {string} */ id) => /** @type {HTMLElement} */ (doc.getElementById(id));
  const home = createHomeView(doc, actions);
  const studio = createStudioView(doc, actions);
  const chat = createChatView(doc, actions.chat);
  const create = createCreateView(doc, {
    ...actions.flow,
    signIn: actions.signIn,
    catalogPage: actions.catalogPage,
    goal: actions.goal,
  });
  /** @type {Shown | undefined} */
  let last;
  /** What the status line was last given: a failure that was put away stays away. @type {unknown} */
  let said;

  pick("open-pair").addEventListener("click", () => actions.openPair());
  pick("refresh").addEventListener("click", () => actions.refresh());
  pick("new-agent").addEventListener("click", () => actions.create());
  pick("back").addEventListener("click", () => actions.back());
  const tabs = /** @type {HTMLElement[]} */ ([...pick("home-tabs").querySelectorAll("[data-tab]")]);
  for (const tab of tabs)
    tab.addEventListener("click", () =>
      actions.home(/** @type {"agents" | "activity"} */ (tab.getAttribute("data-tab"))),
    );

  /** The page's own words: every element that names a message, in the language now. */
  const words = () => {
    doc.documentElement.lang = language();
    const each = (
      /** @type {string} */ name,
      /** @type {(el: HTMLElement, words: string) => void} */ set,
    ) => {
      for (const node of doc.querySelectorAll(`[data-${name}]`))
        set(
          /** @type {HTMLElement} */ (node),
          t(/** @type {HTMLElement} */ (node).dataset[name] ?? ""),
        );
    };
    each("t", (node, words) => {
      node.textContent = words;
    });
    each("label", (node, words) => node.setAttribute("aria-label", words));
    each("example", (node, words) => node.setAttribute("placeholder", words));
    each("progress", (node, words) => node.setAttribute("label", words));
  };
  words();
  pick("home-tabs").addEventListener("keydown", (event) => {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    event.preventDefault();
    const next = last?.route.tab === "agents" ? "activity" : "agents";
    actions.home(next);
    pick(`tab-${next}`).focus();
  });
  doc.addEventListener("keydown", (event) => {
    if (event.defaultPrevented || event.isComposing) return;
    const target = /** @type {HTMLElement | null} */ (event.target);
    const typing = target?.matches?.("input, textarea, select") ?? false;
    if (event.key === "Escape" && !doc.querySelector("dialog[open]")) {
      if (typing && /** @type {HTMLInputElement} */ (target).value) return;
      event.preventDefault();
      actions.back();
    } else if (event.key === "/" && !typing && last?.route.page === "home") {
      event.preventDefault();
      actions.home("agents");
      pick("search").focus();
    }
  });

  /** What a source says, with its one action. */
  const note = (/** @type {"endue" | "local"} */ side, /** @type {Shown} */ shown) => {
    const said = shown.sides[side];
    if (!said.text) return null;
    const action =
      said.action === "sign-in"
        ? el(
            doc,
            "button",
            { type: "button", class: "desk-btn desk-btn-primary", onclick: () => actions.signIn() },
            t("account.signIn"),
          )
        : said.action === "retry"
          ? el(
              doc,
              "button",
              { type: "button", class: "desk-btn", onclick: () => actions.refresh() },
              t("side.retry"),
            )
          : said.state === "ready" && side === "endue"
            ? el(
                doc,
                "button",
                { type: "button", class: "desk-btn", onclick: () => actions.create() },
                t("page.create"),
              )
            : null;
    const at = { "data-side": side, "data-state": said.state };
    if (["error", "offline", "forbidden", "denied"].includes(said.state)) {
      const panel = errorPanel(doc, { text: said.text, error: said.failure, actions: [action] });
      for (const [name, value] of Object.entries(at)) panel.setAttribute(name, value);
      return panel;
    }
    return el(
      doc,
      "div",
      { class: "note desk-empty", ...at },
      el(doc, "p", {}, productText(said.text, doc)),
      action,
    );
  };

  return {
    /** @param {Shown} shown */
    show(shown) {
      last = shown;
      const { page, tab } = shown.route;
      pick("title").textContent = t(TITLES[page]);
      doc.title = t("window.title", {
        page: shown.studio ? shown.studio.card.name : t(TITLES[page]),
        app: t("title"),
      });
      pick("back").hidden = page === "home";
      pick("new-agent").hidden = page === "create";
      const { endue, local, working } = shown.counts;
      pick("counts").textContent = working
        ? t("counts.working", { endue, local, working })
        : t("counts", { endue, local });
      if (shown.notice !== said) showStatus(pick("status"), shown.notice);
      said = shown.notice;

      pick("page-home").hidden = !shown.home;
      pick("page-studio").hidden = !shown.studio;
      pick("page-create").hidden = !shown.create;

      if (shown.home) {
        for (const node of tabs) {
          const on = node.getAttribute("data-tab") === tab;
          node.setAttribute("aria-selected", String(on));
          node.setAttribute("tabindex", on ? "0" : "-1");
        }
        pick("panel-agents").hidden = tab !== "agents";
        pick("panel-activity").hidden = tab !== "activity";
        pick("notes").replaceChildren(
          ...[note("endue", shown), note("local", shown)].filter((n) => n !== null),
        );
        home.show(shown, shown.home);
      }
      if (shown.studio) {
        studio.show(shown.studio);
        chat.show(shown.studio);
      } else studio.left();
      if (shown.create)
        create.show(shown.create, {
          signedOut: shown.sides.endue.state === "signed-out",
          unavailable: shown.sides.endue.state === "unavailable",
        });
    },
    /** The desk's language changed: the page's own words now; the model is drawn again after. */
    words() {
      words();
      studio.keepTyped();
    },
    focusChat: () => chat.focus(),
  };
}

// The page: the two zones that are no destinations, how many connections go outside, and in sentences
// what Traffic cannot see and what is not as it should be. The destinations are the stage's.
import { caught, showError, showStatus } from "@endue-ai/ui";
import { problemText } from "./app.js";
import { h, write } from "./dom.js";
import { LIMITS } from "./model.js";

const ZONES = /** @type {const} */ (["computer", "network"]);
/** How each reason to show nothing looks: what waits on the person, and what this computer has not. */
const LOOKS = /** @type {const} */ ({
  refused: { tone: "attention", icon: "lock" },
  missing: { tone: "warning" },
  unsupported: { tone: "warning" },
  failed: {},
});

/**
 * @param {{
 *   doc: Document,
 *   app: ReturnType<typeof import("./app.js").createTraffic>,
 *   say: ReturnType<typeof import("./words.js").createWords>,
 * }} deps
 */
export function mountPage({ doc, app, say }) {
  const { t } = say;
  const { state } = app;
  const find = (/** @type {string} */ selector) =>
    /** @type {HTMLElement} */ (doc.querySelector(selector));

  /** The page's own words. */
  function label() {
    for (const el of doc.querySelectorAll("[data-t]"))
      write(el, t(/** @type {HTMLElement} */ (el).dataset.t ?? ""));
    for (const el of doc.querySelectorAll("[data-label]"))
      el.setAttribute("aria-label", t(/** @type {HTMLElement} */ (el).dataset.label ?? ""));
    for (const el of doc.querySelectorAll("[data-example]"))
      el.setAttribute("placeholder", t(/** @type {HTMLElement} */ (el).dataset.example ?? ""));
    doc.title = t("title");
    const limits = [
      t("about.looks"),
      ...(LIMITS.shortLived ? [t("about.shortLived")] : []),
      ...(LIMITS.contents ? [] : [t("about.contents")]),
      ...(LIMITS.otherUsers ? [] : [t("about.otherUsers")]),
    ];
    find("#about").replaceChildren(...limits.map((text) => h(doc, "p", {}, text)));
  }

  /** An empty row of a list. */
  function row(/** @type {string} */ id) {
    const part = (/** @type {string} */ name, /** @type {Node[]} */ ...inside) =>
      h(doc, "div", { class: `desk-list-${name}` }, ...inside);
    const text = part("text", part("title"), part("desc"));
    return h(doc, "li", { class: "desk-list-row", "data-id": id }, text, part("meta"));
  }

  /**
   * Show rows in a list. A row that stays is the same element, and one that says the same is left.
   * @param {HTMLElement} list
   * @param {Array<{ id: string, title: string, desc: string, meta: string }>} rows
   */
  function fill(list, rows) {
    const before = /** @type {HTMLElement[]} */ ([...list.children]);
    const known = new Map(before.map((el) => [el.dataset.id, el]));
    const els = rows.map(({ id, ...words }) => {
      const el = known.get(id) ?? row(id);
      for (const [part, text] of Object.entries(words)) {
        const at = el.querySelector(`.desk-list-${part}`);
        if (at) write(at, text);
      }
      return el;
    });
    const same = els.length === before.length && els.every((el, at) => before[at] === el);
    if (!same) list.replaceChildren(...els);
  }

  /**
   * Why nothing was read, with the button that goes on from there.
   * @param {import("./app.js").Problem} problem
   * @returns {import("@endue-ai/ui").ErrorPanel}
   */
  function panelOf(problem) {
    const words = problem.kind === "refused" ? t("again.ask") : t("again.look");
    const again = h(doc, "button", { type: "button", class: "desk-btn" }, words);
    again.addEventListener("click", () => void app.again());
    return {
      ...{ title: t(`problemTitle.${problem.kind}`), cause: problemText(problem, say) },
      ...{ error: problem.error, ...LOOKS[problem.kind] },
      actions: problem.kind === "unsupported" ? [] : [again],
    };
  }

  /** Stands for the lists while there is no look to show: that it reads, or why it cannot. */
  function standing() {
    const { problem, look } = state;
    const why = problem && (!look || problem.kind !== "failed") ? problem : null;
    const reading = !look && !why;
    const el = find("#state");
    el.hidden = !reading;
    const title = t("loading");
    if (reading && el.dataset.key !== title) {
      el.dataset.key = title;
      el.replaceChildren(
        h(doc, "span", { class: "desk-spinner", "aria-hidden": "true" }),
        h(doc, "p", { class: "desk-empty-title" }, title),
      );
    }
    showError(find("#problem"), why && panelOf(why));
    return reading || why !== null;
  }

  /** What the last look missed, said once under the lists. */
  function notes(/** @type {boolean} */ stands) {
    const { look, problem, off } = state;
    const names = off.map((name) => t(`source.${name}`));
    const failed = problem?.kind === "failed" ? problem : null;
    const said = [
      ...(look?.partial ? [t("partial", { count: look.refused })] : []),
      ...(names.length > 0 ? [t("sourcesOff", { names: say.list(names) })] : []),
    ];
    find("#notes").hidden = (said.length === 0 && !failed) || stands;
    showError(find("#notes-failed"), failed && { look: "compact", ...panelOf(failed) });
    write(find("#notes > p"), said.join(" "));
    find("#notes > p").hidden = said.length === 0;
    const again = find("#notes > button");
    again.hidden = names.length === 0;
    write(again, t("again.ask"));
  }

  /** What the journal has to say: that it was cleared, what is wrong with its files, when it has a gap. */
  function journal() {
    const [gap, trouble] = [app.gap(), app.trouble()];
    const { cleared } = state;
    const said = [
      ...(cleared === "cleared" ? [t("cleared.cleared")] : []),
      ...(trouble ? [t(`trouble.${trouble}`)] : []),
      ...(gap ? [t("gap", { from: say.when(gap.from), to: say.when(gap.to) })] : []),
    ].join(" ");
    const kept = cleared && cleared !== "cleared" ? cleared : null;
    find("#journal").hidden = said === "" && !kept;
    const failed = kept && {
      ...caught(kept.error, t("cleared.failed")),
      dismiss: () => {
        state.cleared = null;
        journal();
      },
    };
    showStatus(find("#journal"), failed ?? said);
  }

  function show() {
    const stands = standing();
    find("#lists").hidden = stands;
    find("#clear").hidden = state.problem?.kind === "unsupported";
    if (stands) write(find("#count"), "");
    else if (state.look) {
      const { look } = state;
      const zones = ZONES.map((zone) => ({
        ...{ id: zone, title: t(`zone.${zone}`), desc: t(`zoneAbout.${zone}`) },
        meta: t("connections", { count: look.counts[zone] }),
      }));
      fill(find("#zones"), zones);
      const open = look.connections.filter(({ zone }) => zone === "outside").length;
      write(find("#count"), t("count", { count: open }));
    }
    notes(stands);
    journal();
  }

  /** Ask whether the journal really is to go, or stop asking. */
  function ask(/** @type {boolean} */ on) {
    find("#sure").hidden = !on;
    /** @type {HTMLButtonElement} */ (find("#clear")).disabled = on;
    find(on ? "#keep" : "#clear").focus();
  }

  app.on(show);
  find("#clear").addEventListener("click", () => ask(true));
  find("#keep").addEventListener("click", () => ask(false));
  find("#empty").addEventListener("click", () => {
    ask(false);
    void app.run("endue.traffic.clear").catch(() => {});
  });
  find("#sure").addEventListener("keydown", (event) => {
    if (event.key === "Escape") ask(false);
  });
  find("#notes > button").addEventListener("click", () => void app.again());

  const restyle = () => {
    label();
    show();
  };
  restyle();
  return { restyle, show };
}

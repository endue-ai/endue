// The page: the two zones that are no destinations, the destinations under them, and in sentences what
// Traffic cannot see and what is not as it should be.
import { problemText } from "./app.js";
import { busiest } from "./commands.js";
import { h, write } from "./dom.js";
import { placeOf } from "./journal-lines.js";
import { LIMITS } from "./model.js";

/** How many destinations the list shows. */
const SHOWN = 200;
const ZONES = /** @type {const} */ (["computer", "network"]);

/**
 * @param {{
 *   doc: Document,
 *   app: ReturnType<typeof import("./app.js").createTraffic>,
 *   say: ReturnType<typeof import("./words.js").createWords>,
 *   places: Pick<ReturnType<typeof import("./places.js").createPlaces>, "known" | "on">,
 * }} deps
 */
export function mountPage({ doc, app, say, places }) {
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

  /** What each destination moves and has open now, by its id. @param {import("./model.js").Look} look */
  function live(look) {
    /** @type {Map<string, { open: number, rate: number, name?: string }>} */
    const now = new Map();
    for (const one of look.connections) {
      if (one.zone !== "outside") continue;
      const id = placeOf(one.owner, one.remote);
      const { open = 0, rate = 0, name } = now.get(id) ?? {};
      const more = (one.rateIn ?? 0) + (one.rateOut ?? 0);
      now.set(id, { open: open + 1, rate: rate + more, name: one.name ?? name });
    }
    return now;
  }

  function destinations(/** @type {import("./model.js").Look} */ look) {
    const now = live(look);
    const all = busiest(app.destinations());
    const rows = all.slice(0, SHOWN).map((one) => {
      const { open = 0, rate = 0, name } = now.get(one.id) ?? {};
      const where = places.known(one.address);
      const network = say.network(where);
      return {
        id: one.id,
        title: name ?? one.address,
        desc: [
          ...(where === undefined ? [] : [say.place(where)]),
          ...(network ? [network] : []),
          ...(name ? [one.address] : []),
          say.owner(one.owner),
          t("ports", { count: one.ports.length, ports: one.ports.join(", ") }),
          ...(open > 0 ? [t("open", { count: open })] : []),
          t("since", { at: say.when(one.firstSeen) }),
        ].join(" · "),
        meta: [
          t("moved", { sent: say.bytes(one.bytesOut), received: say.bytes(one.bytesIn) }),
          ...(rate >= 50 ? [say.rate(rate)] : []),
        ].join(" · "),
      };
    });
    fill(find("#places"), rows);
    const open = look.connections.filter(({ zone }) => zone === "outside").length;
    write(find("#count"), t("count", { count: open }));
    // Just after the journal was cleared there are connections and no row.
    find("#nothing").hidden = rows.length > 0 || open > 0;
    find("#more").hidden = all.length <= SHOWN;
    write(find("#more"), t("more", { count: all.length - SHOWN }));
  }

  /** The sentence that stands for the lists, or undefined when there is a look to show. */
  function standing() {
    const { problem, look } = state;
    if (problem && (!look || problem.kind !== "failed")) {
      const again = problem.kind === "refused" ? t("again.ask") : t("again.look");
      const button = problem.kind === "unsupported" ? undefined : again;
      return { title: t(`problemTitle.${problem.kind}`), body: problemText(problem, say), button };
    }
    return look ? undefined : { title: t("loading"), busy: true };
  }

  /** @param {ReturnType<typeof standing>} said */
  function sentence(said) {
    const el = find("#state");
    el.hidden = !said;
    const key = JSON.stringify(said);
    // One that says the same stays, with the keys where they are.
    if (!said || el.dataset.key === key) return;
    el.dataset.key = key;
    const button = said.button
      ? h(doc, "button", { type: "button", class: "desk-btn" }, said.button)
      : undefined;
    button?.addEventListener("click", () => void app.again());
    el.replaceChildren(
      ...(said.busy ? [h(doc, "span", { class: "desk-spinner", "aria-hidden": "true" })] : []),
      h(doc, "p", { class: "desk-empty-title" }, said.title),
      ...(said.body ? [h(doc, "p", {}, said.body)] : []),
      ...(button ? [button] : []),
    );
  }

  /** What the look left out, said once under the lists. */
  function notes() {
    const { look, problem, off } = state;
    const names = off.map((name) => t(`source.${name}`));
    const failed = problem?.kind === "failed";
    const said = [
      ...(failed ? [problemText(problem, say)] : []),
      ...(look?.partial ? [t("partial", { count: look.refused })] : []),
      ...(names.length > 0 ? [t("sourcesOff", { names: say.list(names) })] : []),
    ];
    find("#notes").hidden = said.length === 0 || !find("#state").hidden;
    write(find("#notes p"), said.join(" "));
    const again = find("#notes button");
    again.hidden = !failed && names.length === 0;
    write(again, failed ? t("again.look") : t("again.ask"));
  }

  /** What the journal has to say: that it was cleared, what is wrong with its files, when it has a gap. */
  function journal() {
    const [gap, trouble] = [app.gap(), app.trouble()];
    const said = [
      ...(state.cleared ? [t(`cleared.${state.cleared}`)] : []),
      ...(trouble ? [t(`trouble.${trouble}`)] : []),
      ...(gap ? [t("gap", { from: say.when(gap.from), to: say.when(gap.to) })] : []),
    ];
    find("#journal").hidden = said.length === 0;
    write(find("#journal"), said.join(" "));
  }

  function show() {
    const said = standing();
    sentence(said);
    find("#lists").hidden = Boolean(said);
    find("#clear").hidden = state.problem?.kind === "unsupported";
    if (said) write(find("#count"), "");
    else if (state.look) {
      const { look } = state;
      const zones = ZONES.map((zone) => ({
        ...{ id: zone, title: t(`zone.${zone}`), desc: t(`zoneAbout.${zone}`) },
        meta: t("connections", { count: look.counts[zone] }),
      }));
      fill(find("#zones"), zones);
      destinations(look);
    }
    notes();
    journal();
  }

  /** Ask whether the journal really is to go, or stop asking. */
  function ask(/** @type {boolean} */ on) {
    find("#sure").hidden = !on;
    /** @type {HTMLButtonElement} */ (find("#clear")).disabled = on;
    find(on ? "#keep" : "#clear").focus();
  }

  app.on(show);
  places.on(show);
  find("#clear").addEventListener("click", () => ask(true));
  find("#keep").addEventListener("click", () => ask(false));
  find("#empty").addEventListener("click", () => {
    ask(false);
    void app.run("endue.traffic.clear").catch(() => {});
  });
  find("#sure").addEventListener("keydown", (event) => {
    if (event.key === "Escape") ask(false);
  });
  find("#notes button").addEventListener("click", () => void app.again());

  const restyle = () => {
    label();
    show();
  };
  restyle();
  return { restyle, show };
}

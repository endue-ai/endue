// The window's Notices: whether Traffic tells, by which rules, which database a rule misses, and the
// one switch, which the first time turns every rule on. And what was marked as usual, each undone
// with Remove.
import { h, write } from "./dom.js";
import { allOn, anyOn, RULES } from "./rules.js";

/**
 * @param {{
 *   ctx: any,
 *   doc: Document,
 *   say: ReturnType<typeof import("./words.js").createWords>,
 *   watch: import("./watch.js").Watch,
 *   marked: import("./usual.js").Marked,
 *   places: Pick<ReturnType<typeof import("./places.js").createPlaces>, "has" | "on">,
 * }} deps
 */
export function mountNotices({ ctx, doc, say, watch, marked, places }) {
  const { t } = say;
  const find = (/** @type {string} */ selector) =>
    /** @type {HTMLElement} */ (doc.querySelector(selector));
  const toggle = /** @type {HTMLButtonElement} */ (find("#notices-switch"));

  toggle.addEventListener("click", async () => {
    if (watch.notices()) return void ctx.settings.set("notices", false);
    await ctx.settings.set("notices", true);
    // The first time, every rule is on; after that, the rules stay as the person left them.
    if (!anyOn(watch.rules())) {
      const rules = await Promise.resolve(ctx.settings.get("rules")).catch(() => ({}));
      await ctx.settings.set("rules", allOn(rules));
    }
  });

  function show() {
    const rules = watch.rules();
    const on = RULES.filter((rule) => rules[rule].on).map((rule) => t(`rule.${rule}`));
    write(
      find("#notices-said"),
      !watch.notices()
        ? t("notices.off")
        : on.length > 0
          ? t("notices.on", { rules: say.list(on), days: watch.days() })
          : t("notices.none"),
    );
    write(toggle, watch.notices() ? t("notices.turnOff") : t("notices.turnOn"));
    const has = places.has();
    const missing =
      !has.places && !has.networks
        ? "both"
        : !has.networks
          ? "networks"
          : !has.places
            ? "places"
            : "";
    const note = find("#notices-missing");
    note.hidden = !watch.notices() || missing === "";
    write(note, missing ? t(`notices.missing.${missing}`) : "");
    const marks = marked.list();
    find("#marked-title").hidden = marks.length === 0;
    find("#marked").hidden = marks.length === 0;
    find("#marked").replaceChildren(
      ...marks.map(({ set, value, label }) => {
        const remove = h(doc, "button", { type: "button", class: "desk-btn desk-btn-quiet" });
        write(remove, t("usual.remove"));
        remove.setAttribute("aria-label", t("usual.removeNamed", { what: label }));
        remove.addEventListener("click", () => marked.unmark(set, value));
        return h(
          doc,
          "li",
          { class: "desk-list-row", "data-value": value },
          h(
            doc,
            "div",
            { class: "desk-list-text" },
            h(doc, "div", { class: "desk-list-title" }, label),
          ),
          remove,
        );
      }),
    );
  }

  watch.on(show);
  marked.on(show);
  places.on(show);
  show();
  return { restyle: show };
}

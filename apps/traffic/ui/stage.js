// The globe and the list together: each change of the view is shown in both, and in the open detail
// and the scrubber; when what is shown changes with time alone (a ring ends, a quiet destination
// goes), a timer shows it. And `endue.traffic.show`, which brings the window forward filtered.
import { mountDetail } from "./detail.js";
import { write } from "./dom.js";
import { createExplainer } from "./explain.js";
import { mountGlobe } from "./globe.js";
import { mountHome } from "./home.js";
import { mountList } from "./list.js";
import { mountScrubber } from "./scrubber.js";
import { createSeen } from "./seen.js";
import { createView } from "./view.js";

const KINDS = ["run", "agent", "terminal", "container", "app", "shell", "system", "unknown"];

/**
 * @param {{
 *   ctx: any,
 *   doc: Document,
 *   app: ReturnType<typeof import("./app.js").createTraffic>,
 *   places: ReturnType<typeof import("./places.js").createPlaces>,
 *   files: ReturnType<typeof import("./places-files.js").createPlaceFiles>,
 *   say: ReturnType<typeof import("./words.js").createWords>,
 *   host: { clock: import("./sampler.js").Clock, graphics: import("./draw.js").Graphics,
 *     frame: (draw: () => void) => unknown, reduced: () => boolean },
 *   page: import("./sampler.js").Page,
 *   outline: () => import("./outline.js").Outline,
 *   learning?: (owner: import("@endue-ai/owners/types.js").Owner) => boolean,
 * }} deps `learning` is whether an owner's usual set is still learning, while notices are on
 */
export function mountStage({ ctx, doc, app, places, files, say, host, page, outline, learning }) {
  const { clock } = host;
  const seen = createSeen(ctx.bridge);
  const view = createView({ app, places, clock, seen, outline, learning });
  const explainer = createExplainer(ctx.bridge, clock);
  const built = () => files.state.using.places?.built ?? files.state.using.networks?.built;
  const detail = mountDetail({ doc, view, app, say, clock, built, explainer });
  /** @param {import("./view.js").Row} row */
  const open = (row) => {
    detail.open(row);
    list.reveal(row.id);
  };
  const list = mountList({ doc, view, say, open });
  const home = mountHome({
    doc,
    settings: ctx.settings,
    outline,
    say,
    pickOnGlobe: () => globe.pickHome(),
  });
  const globe = mountGlobe({
    ...{ doc, view, home, say, clock, page, outline, chose: open },
    ...{ graphics: host.graphics, frame: host.frame, reduced: host.reduced },
  });
  const scrubber = mountScrubber({ doc, view, app, say, clock, graphics: host.graphics });
  /** @type {unknown} */
  let timer;
  /** @type {import("./view.js").Row[]} */
  let rows = [];

  function refresh() {
    rows = view.rows();
    list.show(rows);
    globe.show(rows);
    detail.show(rows);
    scrubber.show();
    const open = app.state.look?.connections.some(({ zone }) => zone === "outside") ?? false;
    const find = (/** @type {string} */ selector) =>
      /** @type {HTMLElement} */ (doc.querySelector(selector));
    find("#nothing").hidden =
      rows.length > 0 || open || view.state.filter !== null || view.state.at !== null;
    find("#filtered").hidden = view.state.filter === null;
    write(find("#filtered p"), filterText());
    if (timer !== undefined) clock.clearTimeout(timer);
    const next = view.next();
    timer =
      next === undefined ? undefined : clock.setTimeout(refresh, Math.max(0, next - clock.now()));
  }

  /** What the list is narrowed to, in a sentence. */
  function filterText() {
    const { filter } = view.state;
    if (!filter) return "";
    const what =
      filter.kind === "owner"
        ? say.t(`owner.${filter.value}`)
        : filter.kind === "run"
          ? say.t("filter.run")
          : filter.kind === "country"
            ? say.country(filter.value)
            : filter.kind === "city"
              ? filter.value
              : rows[0]
                ? say.place(rows[0].where)
                : say.t("filter.place");
    return say.t("filtered", { what });
  }

  view.on(refresh);
  home.on(refresh);
  doc.querySelector("#filtered button")?.addEventListener("click", () => view.filterTo(null));
  for (const chip of doc.querySelectorAll("[data-group], [data-sort]"))
    chip.addEventListener("click", () => {
      const { group, sort } = /** @type {HTMLElement} */ (chip).dataset;
      view.set(group ? { group: /** @type {any} */ (group) } : { sort: /** @type {any} */ (sort) });
      restyle();
    });

  function restyle() {
    for (const chip of doc.querySelectorAll("[data-group], [data-sort]")) {
      const { group, sort } = /** @type {HTMLElement} */ (chip).dataset;
      const on = group ? group === view.state.group : sort === view.state.sort;
      chip.setAttribute("aria-pressed", String(on));
    }
    home.restyle();
    globe.restyle();
    detail.restyle();
    scrubber.restyle();
    refresh();
  }

  /** `endue.traffic.show`: the window, forward, filtered by a run, an owner or a place. */
  async function show(/** @type {any} */ args = {}) {
    const { owner, run, place } = args ?? {};
    if (owner !== undefined && !KINDS.includes(owner))
      throw new Error(say.t("wrong.owner", { kinds: KINDS.join(", ") }));
    /** @type {import("./view.js").Filter | null} */
    const filter =
      typeof run === "string" && run
        ? { kind: "run", value: run }
        : owner
          ? { kind: "owner", value: owner }
          : typeof place === "string" && place.trim()
            ? /^[a-z]{2}$/i.test(place.trim())
              ? { kind: "country", value: place.trim().toUpperCase() }
              : { kind: "city", value: place.trim() }
            : null;
    view.set({ filter });
    await forward();
    return { shown: true, filter };
  }

  /** The window, brought forward with the desk's command, or by itself where that is refused. */
  const forward = () =>
    Promise.resolve(ctx.commands.run("desk.apps.open", { app: "endue.traffic" })).catch(() =>
      ctx.surface.show(),
    );

  /** The window at one destination, live and unfiltered: the one a notice is about. @param {string} id */
  async function openAt(id) {
    view.set({ at: null, filter: null, selected: id });
    const row = rows.find((one) => one.id === id);
    if (row) open(row);
    await forward();
  }

  return {
    ...{ view, globe, list, detail, home, seen, restyle, show, openAt },
    rows: () => rows,
    close() {
      scrubber.close();
      if (timer !== undefined) clock.clearTimeout(timer);
    },
  };
}

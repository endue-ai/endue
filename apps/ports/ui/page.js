// The page: the views and filters above, the radar or the list with the detail beside it, and the
// sentence that stands for them when there is nothing to show.
import { caught, showError, showStatus } from "@endue-ai/ui";
import { projectsOf } from "./commands.js";
import { mountDetail } from "./detail.js";
import { h, write } from "./dom.js";
import { commandOf } from "./keys.js";
import { mountList } from "./list.js";
import { markOf } from "./marks.js";
import { KINDS } from "./model.js";
import { mountRadar } from "./radar-view.js";
import { mountStop } from "./stop-view.js";
import { mountStopped } from "./stopped-view.js";
import { mountSweep } from "./sweep-view.js";
import { problemPanel } from "./trouble.js";
import { mountWatches } from "./watch-view.js";

const FILTER = "endue.ports.filter-";

/**
 * @param {{
 *   doc: Document,
 *   app: ReturnType<typeof import("./app.js").createPorts>,
 *   say: ReturnType<typeof import("./words.js").createWords>,
 *   clock: import("./sampler.js").Clock,
 *   frames: import("./motion.js").Frames,
 *   context: (canvas: HTMLCanvasElement) => any,
 *   platform: string | undefined,
 *   kept: any,
 * }} deps `kept` is what `keep` answered before the page was unloaded
 */
export function mountPage(deps) {
  const { doc, app, say, kept } = deps;
  const { t } = say;
  const { state } = app;
  const find = (/** @type {string} */ selector) =>
    /** @type {HTMLElement} */ (doc.querySelector(selector));
  const select = (/** @type {string} */ id) => /** @type {HTMLSelectElement} */ (find(id));
  const text = /** @type {HTMLInputElement} */ (find("#text"));
  const [owner, project, group] = [select("#owner"), select("#project"), select("#group")];
  const views = [...doc.querySelectorAll("[data-view]")].map(
    (el) => /** @type {HTMLElement} */ (el),
  );
  const radar = mountRadar(deps);
  const list = mountList(deps);
  const detail = mountDetail(deps);
  const stop = mountStop(deps);
  const stopped = mountStopped(deps);
  const sweep = mountSweep(deps);
  const watches = mountWatches(deps);
  const VIEWS = ["radar", "list", "stopped", "watches"];
  /** The views that show what Ports keeps rather than the rows. */
  const OWN = ["stopped", "watches"];
  /** @type {string} */
  let view = VIEWS.includes(kept?.view) ? kept.view : "radar";
  if (kept?.order) Object.assign(list.order, kept.order);
  if (kept?.filters) app.narrow(kept.filters);
  let open = false;
  /** Where the panel of a look that did not come stands, inside #state. */
  const trouble = h(doc, "div", {});

  /** The page's own words. */
  function label() {
    const each = (
      /** @type {string} */ name,
      /** @type {(el: HTMLElement, id: string) => void} */ set,
    ) => {
      for (const el of doc.querySelectorAll(`[data-${name}]`))
        set(
          /** @type {HTMLElement} */ (el),
          t(/** @type {HTMLElement} */ (el).dataset[name] ?? ""),
        );
    };
    each("t", write);
    each("label", (el, words) => el.setAttribute("aria-label", words));
    each("example", (el, words) => el.setAttribute("placeholder", words));
    doc.title = t("title");
    const kinds = KINDS.map((kind) => /** @type {const} */ ([kind, say.kind(kind)]));
    options(owner, [["", t("filter.anyOwner")], ...kinds]);
    options(group, [
      ...[
        ["none", t("group.none")],
        ["project", t("group.project")],
        ["owner", t("group.owner")],
      ],
    ]);
    group.value = list.order.group;
    find("#legend").replaceChildren(
      ...kinds.map(([kind, name]) => h(doc, "li", {}, markOf(doc, kind), name)),
    );
  }

  /** A select's options, made anew only when they are others. */
  function options(
    /** @type {HTMLSelectElement} */ el,
    /** @type {readonly (readonly string[])[]} */ list,
  ) {
    const same = el.options.length === list.length;
    if (
      same &&
      list.every(
        ([value, name], at) => el.options[at]?.value === value && el.options[at]?.text === name,
      )
    )
      return;
    el.replaceChildren(...list.map(([value = "", name = ""]) => h(doc, "option", { value }, name)));
  }

  /** The controls, as the filters are. */
  function controls() {
    const { filters, rows } = state;
    if (text.value.trim() !== (filters.text ?? "")) text.value = filters.text ?? "";
    const names = [
      ...new Set([...projectsOf(rows), ...(filters.project ? [filters.project] : [])]),
    ];
    options(project, [["", t("filter.anyProject")], ...names.map((name) => [name, name])]);
    owner.value = filters.owner ?? "";
    project.value = filters.project ?? "";
    find("#left").setAttribute("aria-pressed", String(Boolean(filters.left)));
    find("#network").setAttribute("aria-pressed", String(Boolean(filters.network)));
    find("#sweep-open").hidden = !app.sweep.any();
    // What only a command narrows by shows as a chip that takes it off.
    const others = [
      ...(filters.run ? [t("filter.run", { run: filters.run })] : []),
      ...(filters.ports ? [t("filter.ports", { ports: filters.ports.join(", ") })] : []),
    ];
    find("#other").hidden = others.length === 0;
    write(find("#other"), others.join(", "));
    find("#clear").hidden = Object.keys(filters).length === 0;
    find("#grouping").hidden = view !== "list";
    for (const el of views) el.setAttribute("aria-pressed", String(el.dataset.view === view));
  }

  /** The sentence that stands for the views, or undefined when they have something to show. */
  function standing() {
    const { problem, sample, rows, shown } = state;
    if (problem && (!sample || problem.kind !== "failed")) return { problem };
    if (!sample) return { title: t("loading"), busy: true };
    if (rows.length === 0) return { title: t("nothing.title"), body: t("nothing.body") };
    if (shown.length > 0) return undefined;
    const press = () => app.narrow({});
    return { title: t("noMatch.title"), body: t("noMatch.body"), button: t("filter.clear"), press };
  }

  /** @param {ReturnType<typeof standing>} said */
  function sentence(said) {
    const el = find("#state");
    el.hidden = !said;
    el.classList.toggle("desk-empty", !said?.problem);
    if (!said) return;
    if (said.problem) {
      delete el.dataset.key;
      if (trouble.parentNode !== el) el.replaceChildren(trouble);
      showError(trouble, { ...problemPanel(doc, said.problem, say, again), look: "page" });
      return;
    }
    const key = JSON.stringify(said);
    // One that says the same stays, with the keys where they are.
    if (el.dataset.key === key) return;
    el.dataset.key = key;
    const button = said.button
      ? h(doc, "button", { type: "button", class: "desk-btn" }, said.button)
      : undefined;
    button?.addEventListener("click", () => said.press?.());
    const parts = [
      ...(said.busy ? [h(doc, "span", { class: "desk-spinner", "aria-hidden": "true" })] : []),
      h(doc, "p", { class: "desk-empty-title" }, said.title),
      ...(said.body ? [h(doc, "p", {}, said.body)] : []),
      ...(button ? [button] : []),
    ];
    el.replaceChildren(...parts);
  }

  const again = () => void app.again();

  /** What did not go through while the views have something to show: said over the notes. */
  function troubles() {
    const { problem, sample, uninstalled } = state;
    const { id, app: name, error } = uninstalled ?? {};
    const failed =
      problem?.kind === "failed" && sample
        ? { ...problemPanel(doc, problem, say, again), dismiss: undefined }
        : id && {
            ...caught(error, t("notInstalled", { app: name ?? id })),
            retry: () => void app.install(id),
          };
    showStatus(find("#trouble"), find("#state").hidden && failed ? failed : null);
  }

  /** What the sample could not read, said once under the views. */
  function notes() {
    const { off, sample, missing = [] } = state;
    const gone = new Set(missing.map(({ name }) => name));
    const names = off.filter((name) => !gone.has(name)).map((name) => t(`source.${name}`));
    const toolless = sample?.answer.projects === "no-developer-tools";
    const said = [
      ...missing.map(({ name, label }) =>
        t("sourceMissing", { names: t(`source.${name}`), app: label }),
      ),
      ...(names.length > 0 ? [t("sourcesOff", { names: say.list(names) })] : []),
      ...(toolless ? [t("noGit")] : []),
    ];
    const hidden = said.length === 0 || !find("#state").hidden;
    find("#notes").hidden = hidden;
    write(find("#notes p"), said.join(" "));
    installs(missing);
  }

  /** One Install button for each missing official app, after Ask again (ADR 0911). */
  function installs(/** @type {Array<{ app: string, label: string }>} */ missing) {
    const key = missing.map(({ app }) => app).join();
    const box = find("#notes");
    if (box.dataset.installs === key) return;
    box.dataset.installs = key;
    for (const old of box.querySelectorAll("[data-install]")) old.remove();
    for (const { app: id, label } of missing) {
      const button = h(
        doc,
        "button",
        { type: "button", class: "desk-btn", "data-install": id },
        t("install", { app: label }),
      );
      button.addEventListener("click", () => void app.install(id));
      box.append(button);
    }
  }

  /** Show what the app holds now. */
  function show(sampled = false) {
    const said = OWN.includes(view) ? undefined : standing();
    sentence(said);
    find("#radar").hidden = Boolean(said) || view !== "radar";
    find("#list").hidden = Boolean(said) || view !== "list";
    find("#stopped").hidden = view !== "stopped";
    find("#watches").hidden = view !== "watches";
    if (view === "stopped") stopped.show();
    if (view === "watches") watches.show();
    const [count, total] = [state.shown.length, state.rows.length];
    const counted = count === total ? t("count", { count }) : t("countSome", { count, total });
    write(find("#count"), said ? "" : counted);
    controls();
    troubles();
    notes();
    const [main, other] = view === "radar" ? [radar, list] : [list, radar];
    other.clear();
    if (said || OWN.includes(view)) main.clear();
    else main.show(sampled);
    showDetail();
  }

  function showDetail() {
    const active = doc.activeElement;
    const idle = active === doc.body || find("#detail").contains(active);
    detail.show();
    const shown = state.selected !== null && !find("#detail").hidden && find("#state").hidden;
    find("#detail").hidden = !shown;
    if (shown === open) return;
    open = shown;
    const main = view === "radar" ? radar : list;
    // In a narrow window the detail has the view's place, and takes the keys with it.
    const covered = doc.defaultView?.getComputedStyle(find(`#${view}`)).visibility === "hidden";
    if (open && covered) detail.focus();
    else if (!open && idle && find("#state").hidden) main.focus();
  }

  app.on((change) => {
    if (change === "find") text.focus();
    else if (change === "stop") {
      stop.show();
      if (view === "stopped") stopped.show();
    } else if (change === "sweep") sweep.show();
    else if (change === "watches") {
      if (view === "watches") watches.show();
      showDetail();
    } else if (change === "detail") {
      showDetail();
      if (view === "radar") radar.draw();
      else list.show();
    } else show(change === "sample");
  });

  for (const el of views)
    el.addEventListener("click", () => {
      view = VIEWS.includes(el.dataset.view ?? "") ? (el.dataset.view ?? "radar") : "radar";
      show();
    });
  text.addEventListener("input", () => app.run(`${FILTER}text`, { text: text.value.trim() }));
  owner.addEventListener("change", () => app.run(`${FILTER}owner`, { owner: owner.value }));
  project.addEventListener("change", () => app.run(`${FILTER}project`, { project: project.value }));
  group.addEventListener("change", () => list.group(/** @type {"none"} */ (group.value)));
  find("#left").addEventListener("click", () => app.run(`${FILTER}left`));
  find("#network").addEventListener("click", () => app.run(`${FILTER}network`));
  find("#clear").addEventListener("click", () => app.narrow({}));
  find("#other").addEventListener("click", () =>
    app.narrow({ ...state.filters, run: undefined, ports: undefined }),
  );
  find("#notes button").addEventListener("click", () => void app.again());
  find("#sweep-open").addEventListener("click", () => app.run("endue.ports.sweep"));

  function press(/** @type {KeyboardEvent} */ event) {
    const id = commandOf(event);
    if (id) app.run(id);
    else if (event.key === "Escape" && state.selected !== null && event.target !== text)
      app.select(null);
    else return;
    event.preventDefault();
  }
  doc.addEventListener("keydown", press);
  const sight = () => {
    if (doc.visibilityState === "hidden") radar.rest();
  };
  doc.addEventListener("visibilitychange", sight);

  label();
  show();
  return {
    radar,
    /** The language or the theme is another. */
    restyle() {
      label();
      list.restyle();
      show();
      radar.restyle();
    },
    /** What to keep for when the page is loaded again. */
    keep: () => ({ view, filters: state.filters, order: { ...list.order } }),
    close() {
      doc.removeEventListener("keydown", press);
      doc.removeEventListener("visibilitychange", sight);
      radar.close();
      list.close();
    },
  };
}

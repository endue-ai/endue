import { showFieldError } from "@endue-ai/ui";
import { addSmallBody, bodies, bodyName, byId, children, findBodies, planets } from "./catalog.js";
import { orbitChart } from "./chart.js";
import { jd } from "./clock.js";
import { importProblem, MOST, readSmallBody } from "./import-body.js";
import { orbitAt, position } from "./orbits.js";
import { portraitViewer } from "./portraits.js";

export function facts(container, rows) {
  container.replaceChildren(
    ...rows.map(([label, value]) => {
      const row = document.createElement("div"),
        dt = document.createElement("dt"),
        dd = document.createElement("dd");
      dt.textContent = label;
      dd.textContent = value;
      row.append(dt, dd);
      return row;
    }),
  );
}
export function observatory(get, t, language, now) {
  let selected = "earth",
    host = "sun",
    visible = [],
    lastFacts = "";
  const pick = get("body"),
    search = get("search"),
    chips = get("family-picks");
  const name = (b) => bodyName(b, t);
  const chart = orbitChart(get("chart"), (id) => choose(id));
  const portrait = portraitViewer(get, t);
  const ranked = [
    "m-301",
    "m-401",
    "m-402",
    "m-501",
    "m-502",
    "m-503",
    "m-504",
    "m-601",
    "m-602",
    "m-603",
    "m-604",
    "m-605",
    "m-606",
    "m-608",
    "m-701",
    "m-702",
    "m-703",
    "m-704",
    "m-705",
    "m-801",
    "m-802",
    "m-808",
  ];
  const favorites = ranked.map((id) => byId.get(id));
  function options() {
    const query = search.value.trim();
    const all = query ? findBodies(query, t) : [byId.get(host), ...children(host)];
    // The common subjects come first, even though the small-body catalog is ordered by designation.
    const top =
      host === "sun" && !query
        ? [
            byId.get("sun"),
            ...planets,
            ...children("sun").filter((b) => b.kind === "dwarf"),
            byId.get("sb-1P"),
          ]
        : [];
    const list = [...new Set([...top, ...all])];
    pick.replaceChildren(
      ...list.map((body) => {
        const label = name(body);
        const parent = byId.get(body.parent);
        return new Option(query && parent ? `${label} · ${name(parent)}` : label, body.id);
      }),
    );
    // Selecting the first match must work even when it is the only result.
    if (query && list.length) pick.prepend(new Option(t("pickResult"), ""));
    pick.value = list.some((b) => b.id === selected) ? selected : "";
    pick.disabled = !list.length;
    get("search-status").textContent = query ? t("matches", { n: list.length }) : "";
  }
  function choose(id) {
    const focus = document.activeElement;
    const chartFocused = get("chart").contains(focus);
    const chipFocused = chips.contains(focus);
    const body = byId.get(id);
    if (!body) return;
    if (id !== host) host = body.parent ?? "sun";
    selected = id;
    search.value = "";
    rebuild();
    if (chartFocused)
      get("chart")
        .querySelector(`[data-body="${CSS.escape(id)}"]`)
        ?.focus();
    if (chipFocused) chips.querySelector('[aria-pressed="true"]')?.focus();
  }
  function rebuild() {
    const family = children(host);
    const primary = byId.get(host);
    const subject = byId.get(selected);
    const preferred = host === "sun" ? planets : favorites.filter((b) => b?.parent === host);
    visible = [
      ...new Set([
        ...preferred,
        ...(preferred.length ? [] : family.slice(0, 8)),
        ...(subject.parent === host ? [subject] : []),
      ]),
    ];
    get("home").hidden = host === "sun";
    get("system-title").textContent =
      host === "sun" ? t("mapHeading") : t("moonSystem", { name: name(primary) });
    get("body-name").textContent = name(subject);
    portrait(selected);
    get("kind").textContent = t(`kind.${subject.kind}`);
    const noteKey = `note.${subject.id.replaceAll("-", "")}`;
    const note = t(noteKey);
    get("body-note").textContent =
      note !== noteKey
        ? note
        : !subject.elements && subject.id !== "sun" && !subject.terms
          ? t("unplotted")
          : "";
    const count = children(selected).length;
    const explore = get("explore");
    explore.hidden = !count || selected === host || selected === "sun";
    explore.textContent = t("explore", { n: count });
    chips.replaceChildren(
      ...visible.map((body) => {
        const btn = document.createElement("button");
        btn.className = "desk-chip";
        btn.textContent = name(body);
        btn.setAttribute("aria-pressed", String(body.id === selected));
        btn.addEventListener("click", () => choose(body.id));
        return btn;
      }),
    );
    options();
    chart.configure(host, visible, selected, t, now());
    lastFacts = "";
    draw(now());
  }
  function draw(ms) {
    chart.draw(ms);
    const subject = byId.get(selected);
    const orbit = orbitAt(subject, jd(ms));
    const format = new Intl.NumberFormat(language(), { maximumFractionDigits: 3 });
    const rows = [];
    if (subject.parent) rows.push([t("parent"), name(byId.get(subject.parent))]);
    if (orbit) {
      const km = subject.kind === "moon";
      const radius = Math.hypot(...position(orbit));
      rows.push(
        [
          t("distance"),
          t(km ? "km" : "au", {
            n: km ? Math.round(radius).toLocaleString(language()) : format.format(radius),
          }),
        ],
        [t("period"), t("days", { n: format.format(orbit.period) })],
      );
    }
    if (subject.kind !== "moon" && subject.kind !== "star")
      rows.push([t("moons"), String(children(subject.id).length)]);
    if (subject.id === "sun") rows.push([t("catalogSize"), String(bodies.length)]);
    if (subject.year) rows.push([t("discovery"), subject.year]);
    if (subject.alias && subject.alias !== subject.name)
      rows.push([t("designation"), subject.alias]);
    const key = JSON.stringify(rows);
    if (key !== lastFacts) {
      facts(get("body-facts"), rows);
      lastFacts = key;
    }
  }
  search.addEventListener("input", options);
  search.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && pick.options.length === 2 && pick.options[0].value === "")
      choose(pick.options[1].value);
  });
  pick.addEventListener("change", () => choose(pick.value));
  get("home").addEventListener("click", () => {
    selected = host;
    host = "sun";
    search.value = "";
    rebuild();
  });
  get("explore").addEventListener("click", () => {
    host = selected;
    search.value = "";
    rebuild();
  });
  const input = get("import-file");
  input.addEventListener("change", async () => {
    const file = input.files[0];
    if (!file) return;
    get("import-result").textContent = "";
    showFieldError(input, get("import-error"));
    try {
      if (file.size > MOST) throw Error("size");
      const body = addSmallBody(readSmallBody(JSON.parse(await file.text())));
      choose(body.id);
      get("import-result").textContent = t("addResult", { name: name(body) });
    } catch (error) {
      showFieldError(input, get("import-error"), importProblem(error, t));
    } finally {
      input.value = "";
    }
  });
  return { rebuild, draw };
}

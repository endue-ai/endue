// Here: where the arcs start, a place the person picks once on the globe or by a city's name, kept in
// `endue.traffic.home` as `{ lat, lon, label }`. Until then the arcs start at the near pole and a
// sentence asks for it. The computer's own address is never fetched to find it.
import { combobox } from "@endue-ai/ui";
import { write } from "./dom.js";
import { citiesNamed, cityNear, countryAt } from "./outline.js";

/**
 * @typedef {{ lat: number, lon: number, label: string }} Home
 * @typedef {import("./outline.js").City} City
 */

/** @returns {Home | null} */
export function homeOf(/** @type {any} */ value) {
  const fits = (/** @type {unknown} */ n, /** @type {number} */ most) =>
    typeof n === "number" && Number.isFinite(n) && Math.abs(n) <= most;
  if (!value || !fits(value.lat, 90) || !fits(value.lon, 180)) return null;
  return {
    lat: value.lat,
    lon: value.lon,
    label: typeof value.label === "string" ? value.label : "",
  };
}

/**
 * @param {{
 *   doc: Document,
 *   settings: { get(key: string): Promise<unknown>, set(key: string, value: unknown): Promise<void>,
 *     onChange(hear: (change: { key: string, value: unknown }) => void): unknown },
 *   outline: () => import("./outline.js").Outline,
 *   say: ReturnType<typeof import("./words.js").createWords>,
 *   pickOnGlobe: () => void,
 * }} deps
 */
export function mountHome({ doc, settings, outline, say, pickOnGlobe }) {
  const { t } = say;
  const find = (/** @type {string} */ selector) =>
    /** @type {HTMLElement} */ (doc.querySelector(selector));
  /** @type {Home | null} */
  let home = null;
  let missing = "";
  /** @type {Set<() => void>} */
  const heard = new Set();

  function show() {
    find("#home").hidden = home !== null;
    find("#home-said").hidden = home === null;
    write(find("#home-said p"), home ? t("home.said", { place: home.label }) : "");
    const note = find("#home-note");
    note.hidden = missing === "";
    write(note, missing ? t("home.none", { name: missing }) : "");
  }

  function set(/** @type {unknown} */ value) {
    home = homeOf(value);
    show();
    for (const hear of heard) hear();
  }

  function save(/** @type {Home} */ value) {
    missing = "";
    set(value);
    void Promise.resolve(settings.set("home", value)).catch(() => {});
  }

  const input = /** @type {HTMLInputElement} */ (find("#home-city"));
  /** The city taken from the list, since more than one may have its name. @type {City | undefined} */
  let taken;
  // The list is of the cities so called, each with its country, before the field opens it.
  input.addEventListener("input", () =>
    cities.offer(
      citiesNamed(outline(), input.value).map((city) => ({
        value: city.name,
        note: say.country(city.code),
        city,
      })),
    ),
  );
  const cities = combobox(input, {
    options: [],
    picked: (option) => {
      taken = /** @type {typeof option & { city: City }} */ (option).city;
    },
  });
  find("#home-form").addEventListener("submit", (event) => {
    event.preventDefault();
    const [first] = citiesNamed(outline(), input.value, 1);
    const city = taken?.name === input.value ? taken : first;
    if (!city) {
      missing = input.value.trim();
      return show();
    }
    save({ lat: city.lat, lon: city.lon, label: `${city.name}, ${say.country(city.code)}` });
    input.value = "";
  });
  for (const button of doc.querySelectorAll('[data-act="home-pick"]'))
    button.addEventListener("click", pickOnGlobe);
  find("#home-said button").addEventListener("click", () => {
    home = null;
    show();
    input.focus();
  });
  void Promise.resolve(settings.get("home")).then(set, () => set(null));
  settings.onChange(({ key, value }) => {
    if (key === "home") set(value);
  });

  return {
    value: () => home,
    /** Hear when here changes. @param {() => void} hear */
    on: (hear) => heard.add(hear),
    /** Here is this point of the globe, called by the nearest city or its country. */
    pickAt(/** @type {number} */ lon, /** @type {number} */ lat) {
      const city = cityNear(outline(), lon, lat);
      const country = countryAt(outline(), lon, lat);
      const label = city
        ? `${city.name}, ${say.country(city.code)}`
        : country
          ? country.code === "--"
            ? country.name
            : say.country(country.code)
          : t("home.point", { lat: lat.toFixed(1), lon: lon.toFixed(1) });
      save({ lat, lon, label });
    },
    restyle: show,
  };
}

// The earth Traffic draws, from assets/outline.txt (dev/make-outline.mjs): each country's code, name,
// label point and outer rings, and a table of cities. Where an answer of the database of places is on
// it, which country a point is in, and which cities a name may mean.

/**
 * @typedef {{ code: string, name: string, label: [number, number], rings: Float32Array[],
 *   boxes: Array<[number, number, number, number]> }} Country
 * @typedef {{ code: string, lon: number, lat: number, name: string, key: string }} City
 * @typedef {{ countries: Country[], cities: City[], points: number }} Outline
 * @typedef {{ lon: number, lat: number, exact: boolean }} Point
 */

/** An outline with nothing in it, until the asset is read. @type {Outline} */
export const EMPTY = { countries: [], cities: [], points: 0 };

/** A name as a search compares it: no case, no accents, no punctuation. */
export const keyOf = (/** @type {string} */ name) =>
  name
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();

/** @param {string} text @returns {Outline} */
export function parseOutline(text) {
  /** @type {Country[]} */
  const countries = [];
  /** @type {City[]} */
  const cities = [];
  let points = 0;
  for (const line of text.split("\n")) {
    if (line.startsWith("C ")) {
      const [head = "", ...rings] = line.slice(2).split("|");
      const [code = "--", lon = "0", lat = "0", ...name] = head.split(" ");
      /** @type {Country} */
      const country = { code, name: name.join(" "), label: [+lon, +lat], rings: [], boxes: [] };
      for (const ring of rings) {
        const values = new Float32Array(ring.split(/[ ,]/).map(Number));
        country.rings.push(values);
        country.boxes.push(boxOf(values));
        points += values.length / 2;
      }
      countries.push(country);
    } else if (line.startsWith("P ")) {
      for (const one of line.slice(2).split(";")) {
        const [code = "", lon = "0", lat = "0", ...name] = one.split(" ");
        const said = name.join(" ");
        cities.push({ code, lon: +lon, lat: +lat, name: said, key: keyOf(said) });
      }
    }
  }
  return { countries, cities, points };
}

/** @param {Float32Array} ring @returns {[number, number, number, number]} */
function boxOf(ring) {
  const box = /** @type {[number, number, number, number]} */ ([180, 90, -180, -90]);
  for (let at = 0; at < ring.length; at += 2) {
    const [lon, lat] = [ring[at] ?? 0, ring[at + 1] ?? 0];
    box[0] = Math.min(box[0], lon);
    box[1] = Math.min(box[1], lat);
    box[2] = Math.max(box[2], lon);
    box[3] = Math.max(box[3], lat);
  }
  return box;
}

/** Whether a point is inside a ring: a ray to the east crosses its edges an odd number of times. */
function inside(
  /** @type {Float32Array} */ ring,
  /** @type {number} */ lon,
  /** @type {number} */ lat,
) {
  let odd = false;
  for (let at = 0, before = ring.length - 2; at < ring.length; before = at, at += 2) {
    const [x1, y1, x2, y2] = [
      ring[at] ?? 0,
      ring[at + 1] ?? 0,
      ring[before] ?? 0,
      ring[before + 1] ?? 0,
    ];
    if (y1 > lat !== y2 > lat && lon < ((x2 - x1) * (lat - y1)) / (y2 - y1) + x1) odd = !odd;
  }
  return odd;
}

/** The country a point is in, or undefined over the sea. @param {Outline} outline */
export function countryAt(outline, /** @type {number} */ lon, /** @type {number} */ lat) {
  return outline.countries.find(({ rings, boxes }) =>
    rings.some((ring, at) => {
      const [w, s, e, n] = boxes[at] ?? [0, 0, 0, 0];
      return lon >= w && lon <= e && lat >= s && lat <= n && inside(ring, lon, lat);
    }),
  );
}

/** The cities a name may mean, the most populous first. @param {Outline} outline */
export function citiesNamed(outline, /** @type {string} */ query, most = 8) {
  const key = keyOf(query);
  if (!key) return [];
  const exact = outline.cities.filter((city) => city.key === key);
  const starts = outline.cities.filter((city) => city.key !== key && city.key.startsWith(key));
  return [...exact, ...starts].slice(0, most);
}

/** The city nearest a point, within about 300 km, for a name to call it by. @param {Outline} outline */
export function cityNear(outline, /** @type {number} */ lon, /** @type {number} */ lat) {
  let best;
  let near = 3;
  for (const city of outline.cities) {
    const far = Math.hypot((city.lon - lon) * Math.cos((lat * Math.PI) / 180), city.lat - lat);
    if (far < near) [best, near] = [city, far];
  }
  return best;
}

/**
 * Where an answer of the database is on the earth: its position when it has one, else its city's in
 * the table, else its country's label point. Undefined is Unplaced.
 * @param {Outline} outline @param {import("./places.js").Answer | undefined} answer
 * @returns {Point | undefined}
 */
export function pointOf(outline, answer) {
  if (!answer || typeof answer !== "object") return undefined;
  if (answer.lat !== undefined && answer.lon !== undefined)
    return { lon: answer.lon, lat: answer.lat, exact: true };
  if (!answer.country) return undefined;
  const key = answer.city ? keyOf(answer.city) : "";
  const city = key && outline.cities.find((one) => one.code === answer.country && one.key === key);
  if (city) return { lon: city.lon, lat: city.lat, exact: false };
  const country = outline.countries.find(({ code }) => code === answer.country);
  return country ? { lon: country.label[0], lat: country.label[1], exact: false } : undefined;
}

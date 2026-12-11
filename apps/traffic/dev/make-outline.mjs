#!/usr/bin/env node
// Writes assets/outline.txt, the earth Traffic draws: Natural Earth's 1:110m countries and its 1:50m
// populated places, version 5.1.2, in the public domain (https://www.naturalearthdata.com/about/terms-of-use/).
//   base=https://raw.githubusercontent.com/nvkelso/natural-earth-vector/v5.1.2/geojson
//   curl -O $base/ne_110m_admin_0_countries.geojson -O $base/ne_50m_populated_places_simple.geojson
//   node apps/traffic/dev/make-outline.mjs ne_110m_admin_0_countries.geojson ne_50m_populated_places_simple.geojson
// A country is a line, `C <code> <label lon> <label lat> <name>|<ring>|…` ("--" when it has no code),
// each ring its outer points as `<lon>,<lat>` with spaces between. Cities go 25 to a line, the most
// populous first: `P <code> <lon> <lat> <name>;<code> …`. Fewer than 400 lines in all.
import { writeFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join } from "node:path";

const [countriesPath, placesPath] = process.argv.slice(2);
if (!countriesPath || !placesPath) {
  console.error("usage: make-outline.mjs <countries.geojson> <populated places.geojson>");
  process.exit(2);
}

const read = async (/** @type {string} */ path) => JSON.parse(await readFile(path, "utf8"));
const at = (/** @type {number} */ value) => String(Math.round(value * 100) / 100);
const codeOf = (/** @type {Record<string, string>} */ p) =>
  [p.ISO_A2, p.ISO_A2_EH].find((code) => /^[A-Z]{2}$/.test(code ?? "")) ?? "--";
const clean = (/** @type {string} */ name) => name.replace(/\s+/g, " ").trim();

const countries = await read(countriesPath);
const places = await read(placesPath);
const lines = [
  "# Natural Earth 5.1.2: 1:110m countries and 1:50m populated places, public domain.",
  "# Written by apps/traffic/dev/make-outline.mjs; see its header for the lines.",
];
const features = [...countries.features].sort((a, b) =>
  a.properties.NAME.localeCompare(b.properties.NAME),
);
for (const { properties: p, geometry } of features) {
  const polygons = geometry.type === "Polygon" ? [geometry.coordinates] : geometry.coordinates;
  const rings = polygons.map(([outer]) => {
    const points = outer.map((/** @type {number[]} */ [lon, lat]) => `${at(lon)},${at(lat)}`);
    // Two decimals can make neighbours equal; one of them is enough.
    return points.filter((one, i) => one !== points[i - 1]).join(" ");
  });
  lines.push(
    [`C ${codeOf(p)} ${at(p.LABEL_X)} ${at(p.LABEL_Y)} ${clean(p.NAME)}`, ...rings].join("|"),
  );
}
const cities = [...places.features]
  .filter(({ properties: p }) => /^[A-Z]{2}$/.test(p.iso_a2 ?? ""))
  .sort((a, b) => b.properties.pop_max - a.properties.pop_max);
const said = cities.map(
  ({ properties: p }) =>
    `${p.iso_a2} ${at(p.longitude)} ${at(p.latitude)} ${clean(p.nameascii || p.name).replace(/[;|]/g, " ")}`,
);
for (let from = 0; from < said.length; from += 25)
  lines.push(`P ${said.slice(from, from + 25).join(";")}`);

const out = join(import.meta.dirname, "../assets/outline.txt");
writeFileSync(out, `${lines.join("\n")}\n`);
console.log(`${out}: ${features.length} countries, ${cities.length} cities`);

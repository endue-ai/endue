import innerMoons from "./data/companions-inner.js";
import outerMoons from "./data/companions-outer.js";
import gasMoons from "./data/moons-other.js";
import saturnMoons from "./data/moons-saturn.js";
import planetRows from "./data/planets.js";
import innerBodies from "./data/small-inner.js";
import outerBodies from "./data/small-outer.js";

const rows = (...parts) => parts.flatMap((part) => part.split("\n").map((line) => line.split(";")));
const elements = (fields) => (fields[0] ? fields.slice(0, 8).map(Number) : null);
const dwarfs = new Set(["1", "134340", "136108", "136472", "136199"]);
const sun = { id: "sun", name: "Sun", kind: "star", parent: null };
export const planets = rows(planetRows).map(([name, ...terms]) => ({
  id: name.toLowerCase(),
  name,
  kind: "planet",
  parent: "sun",
  terms: terms.map(Number),
}));
const smallBodies = rows(innerBodies, outerBodies).map(([des, name, group, ...fields]) => ({
  id: `sb-${des}`,
  name,
  alias: des,
  parent: "sun",
  kind: dwarfs.has(des) ? "dwarf" : des === "1P" ? "comet" : group === "TNO" ? "tno" : "asteroid",
  elements: elements(fields),
}));
const majorMoons = rows(gasMoons, saturnMoons).map(([host, code, name, ...fields]) => ({
  id: `m-${code}`,
  name,
  kind: "moon",
  parent: host === "Pluto" ? "sb-134340" : host.toLowerCase(),
  elements: elements(fields),
  frame: fields[8],
  year: fields[9],
  alias: fields[10],
}));
const companions = rows(innerMoons, outerMoons).map(([des, index, name, year, ...fields]) => ({
  id: `c-${des}-${index}`,
  name,
  index,
  year,
  kind: "moon",
  parent: `sb-${des}`,
  elements: elements(fields),
  frame: fields[8],
}));

export const bodies = [sun, ...planets, ...smallBodies, ...majorMoons, ...companions];
export const byId = new Map(bodies.map((b) => [b.id, b]));
/** @type {Map<string, (typeof bodies)[number][]>} */
const systems = new Map();
for (const body of bodies) {
  if (!body.parent) continue;
  if (!systems.has(body.parent)) systems.set(body.parent, []);
  systems.get(body.parent).push(body);
}
export const children = (id) => systems.get(id) ?? [];
export function bodyName(body, t) {
  const key = `body.${body.id.replaceAll("-", "")}`;
  const label = t(key);
  return label !== key ? label : body.name || t("unnamed", { n: body.index });
}
export function findBodies(query, t) {
  const norm = (value) => value.toLowerCase().replace(/[\s/_()-]+/g, "");
  const text = norm(query.trim());
  if (!text) return [];
  return bodies.filter((body) => {
    const host = byId.get(body.parent);
    return norm(
      [bodyName(body, t), body.name, body.alias, host && bodyName(host, t), host?.name].join(" "),
    ).includes(text);
  });
}

export function addSmallBody(body) {
  if (!byId.has(body.id)) {
    byId.set(body.id, body);
    bodies.push(body);
    systems.get("sun").push(body);
  }
  return byId.get(body.id);
}

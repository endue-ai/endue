// Filter, sort and search over the lists (DOCK-19), without the DOM. A query is words and terms:
// `web state:running project:shop -is:stopped port:8080`. Every word must match somewhere (name,
// service, project, image, id, status, ports); every term must hold; a leading `-` negates. Sorting
// is stable and never reorders what it cannot compare.

import { bucketOf, parseSize } from "./overview.js";
import { statsFor } from "./parse-engine.js";
import { portText } from "./parse-list.js";
import { t } from "./words.js";

/**
 * @typedef {import("./parse-list.js").Container} Container
 * @typedef {import("./parse-list.js").Image} Image
 * @typedef {import("./parse-list.js").Volume} Volume
 * @typedef {import("./parse-list.js").Network} Network
 * @typedef {import("./parse-engine.js").Stats} Stats
 * @typedef {{ key: string, value: string, not: boolean }} Term
 * @typedef {{ words: string[], terms: Term[] }} Query
 * @typedef {{ key: string, desc: boolean }} Sort
 * @typedef {{ query: string, sort: Sort }} Prefs
 */

export const CONTAINER_SORTS = /** @type {const} */ ([
  "name",
  "state",
  "cpu",
  "memory",
  "uptime",
  "image",
]);
export const IMAGE_SORTS = /** @type {const} */ (["name", "size", "created", "used"]);
export const NAME_SORTS = /** @type {const} */ (["name"]);

/** The sorts each list offers, the first its default. */
export const SORTS = /** @type {Record<string, readonly string[]>} */ ({
  containers: CONTAINER_SORTS,
  compose: NAME_SORTS,
  images: IMAGE_SORTS,
  volumes: NAME_SORTS,
  networks: NAME_SORTS,
});

/** A chip: its label is worded when it is read, in the desk's language of then. */
const chip = (/** @type {string} */ id, /** @type {string} */ term) => ({
  get label() {
    return t(id);
  },
  term,
});

/** The state chips over a list: a label and the term it puts in the query. */
export const CHIPS = /** @type {Record<string, Array<{ label: string, term: string }>>} */ ({
  containers: [
    chip("common.all", ""),
    chip("query.chip.running", "is:running"),
    chip("query.chip.unhealthy", "is:unhealthy"),
    chip("query.chip.stopped", "is:stopped"),
  ],
  images: [
    chip("common.all", ""),
    chip("query.chip.inUse", "is:used"),
    chip("query.chip.unused", "is:unused"),
    chip("query.chip.dangling", "is:dangling"),
  ],
  volumes: [
    chip("common.all", ""),
    chip("query.chip.named", "is:named"),
    chip("query.chip.anonymous", "is:anonymous"),
  ],
});

/** A sort key as the status line names it ("Sorted by cpu."). */
export const sortWord = (/** @type {string} */ key) => t(`query.by.${key}`);

/** @param {string} text @returns {Query} */
export function parseQuery(text) {
  /** @type {Query} */
  const query = { words: [], terms: [] };
  for (const raw of text.trim().split(/\s+/)) {
    if (raw === "" || raw === "-") continue;
    const not = raw.startsWith("-") && raw.length > 1;
    const part = not ? raw.slice(1) : raw;
    const colon = part.indexOf(":");
    if (colon > 0 && colon < part.length - 1)
      query.terms.push({
        key: part.slice(0, colon).toLowerCase(),
        value: part.slice(colon + 1).toLowerCase(),
        not,
      });
    else if (!not) query.words.push(part.toLowerCase());
    else query.terms.push({ key: "word", value: part.toLowerCase(), not: true });
  }
  return query;
}

/** The query with a chip's term in place of any other `is:` term. */
export function withChip(/** @type {string} */ text, /** @type {string} */ term) {
  const rest = text
    .split(/\s+/)
    .filter((part) => part !== "" && !/^is:/i.test(part))
    .join(" ");
  return [rest, term].filter(Boolean).join(" ");
}

/** The `is:` term a query holds, so the chip that put it there shows as chosen. */
export const chipOf = (/** @type {string} */ text) =>
  text
    .split(/\s+/)
    .find((part) => /^is:/i.test(part))
    ?.toLowerCase() ?? "";

const has = (/** @type {string} */ hay, /** @type {string} */ value) =>
  hay.toLowerCase().includes(value);

/**
 * Every term and word holds, given what each term key means for the item (`terms`, one test per
 * key) and the text words search. A term with a key the list does not know searches as a word.
 * @template T
 * @param {Query} query
 * @param {Record<string, (item: T, value: string) => boolean>} terms
 * @param {T} item
 * @param {string} hay
 */
function matches(query, terms, item, hay) {
  const lower = hay.toLowerCase();
  for (const word of query.words) if (!lower.includes(word)) return false;
  for (const t of query.terms) {
    const test = t.key !== "word" && Object.hasOwn(terms, t.key) ? terms[t.key] : undefined;
    const held = test ? test(item, t.value) : lower.includes(t.value);
    if (held === t.not) return false;
  }
  return true;
}

/** What `is:` and `state:` mean for a container: a docker state or one of the overview's buckets. */
function stateIs(/** @type {Container} */ c, /** @type {string} */ value) {
  if (value === "stopped") return bucketOf(c) === "stopped";
  if (value === "unhealthy" || value === "healthy" || value === "starting")
    return c.health === value;
  return c.state === value || bucketOf(c) === value;
}

const inProject = (/** @type {{ project: string }} */ o, /** @type {string} */ value) =>
  o.project.toLowerCase() === value;

/** The terms a container search knows, by key. @type {Record<string, (c: Container, value: string) => boolean>} */
export const CONTAINER_TERMS = {
  is: (c, value) => (value === "standalone" ? c.project === "" : stateIs(c, value)),
  state: stateIs,
  health: (c, value) => (c.health ?? "none") === value,
  project: inProject,
  stack: inProject,
  service: (c, value) => c.service.toLowerCase() === value,
  image: (c, value) => has(c.image, value),
  name: (c, value) => has(c.name, value),
  id: (c, value) => c.id.startsWith(value),
  port: (c, value) => c.ports.some((p) => p.host === value || p.container === value),
};

/** @param {Container} c @param {Query} query */
export function matchContainer(c, query) {
  const ports = c.ports.map(portText).join(" ");
  const hay = `${c.name} ${c.service} ${c.project} ${c.image} ${c.id.slice(0, 12)} ${c.status} ${ports}`;
  return matches(query, CONTAINER_TERMS, c, hay);
}

/** "Up 6 hours (healthy)" as seconds up; -1 when it is not up. */
export function uptimeOf(/** @type {string} */ status) {
  const up = /^Up (.+?)(?: \(.*\))?$/.exec(status)?.[1];
  if (!up) return -1;
  if (/^less than a second/i.test(up)) return 0;
  const found = /^(about an?|an?|\d+) (second|minute|hour|day|week|month|year)s?/i.exec(up);
  if (!found) return 0;
  const n = /^\d+$/.test(found[1] ?? "") ? Number(found[1]) : 1;
  const unit = /** @type {Record<string, number>} */ ({
    second: 1,
    minute: 60,
    hour: 3600,
    day: 86_400,
    week: 604_800,
    month: 2_592_000,
    year: 31_536_000,
  })[(found[2] ?? "").toLowerCase()];
  return n * (unit ?? 0);
}

/** The order of the states when sorting by state: what needs looking at first. */
const STATE_ORDER = ["unhealthy", "restarting", "paused", "running", "stopped"];

/**
 * @template T
 * @param {T[]} list
 * @param {(item: T) => string | number} key
 * @param {boolean} desc
 */
function sortBy(list, key, desc) {
  return list
    .map((item, index) => ({ item, index, key: key(item) }))
    .sort((a, b) => {
      const order =
        typeof a.key === "number" && typeof b.key === "number"
          ? a.key - b.key
          : String(a.key).localeCompare(String(b.key));
      return (desc ? -order : order) || a.index - b.index;
    })
    .map((entry) => entry.item);
}

/**
 * @param {Container[]} list
 * @param {string} text The query.
 * @param {Sort} sort
 * @param {Map<string, Stats>} [stats] For the CPU and memory sorts.
 */
export function viewContainers(list, text, sort, stats = new Map()) {
  const query = parseQuery(text);
  const shown = list.filter((c) => matchContainer(c, query));
  const use = (/** @type {Container} */ c) => statsFor(stats, c.id);
  const keys = /** @type {Record<string, (c: Container) => string | number>} */ ({
    name: (c) => c.name,
    state: (c) => STATE_ORDER.indexOf(bucketOf(c)),
    cpu: (c) => use(c)?.cpu ?? -1,
    memory: (c) => parseSize(use(c)?.memText.split(" / ")[0] ?? ""),
    uptime: (c) => uptimeOf(c.status),
    image: (c) => c.image,
  });
  return sortBy(shown, keys[sort.key] ?? keys.name ?? ((c) => c.name), sort.desc);
}

const inRepo = (/** @type {Image} */ i, /** @type {string} */ value) => has(i.repository, value);
/** The terms an image search knows, by key. @type {Record<string, (i: Image, value: string) => boolean>} */
export const IMAGE_TERMS = {
  is: (i, value) =>
    value === "dangling"
      ? i.dangling
      : value === "unused"
        ? i.containers === 0
        : value === "used" && (i.containers ?? 0) > 0,
  repo: inRepo,
  repository: inRepo,
  tag: (i, value) => i.tag.toLowerCase() === value,
  id: (i, value) => i.id.replace(/^sha256:/, "").startsWith(value),
};

/** @param {Image} i @param {Query} query */
export function matchImage(i, query) {
  const hay = `${i.ref} ${i.repository} ${i.tag} ${i.id.replace(/^sha256:/, "").slice(0, 12)}`;
  return matches(query, IMAGE_TERMS, i, hay);
}

/** @param {Image[]} list @param {string} text @param {Sort} sort */
export function viewImages(list, text, sort) {
  const query = parseQuery(text);
  const keys = /** @type {Record<string, (i: Image) => string | number>} */ ({
    name: (i) => `${i.dangling ? 1 : 0}${i.ref}`,
    size: (i) => parseSize(i.size),
    created: (i) => i.created,
    used: (i) => i.containers ?? -1,
  });
  return sortBy(
    list.filter((i) => matchImage(i, query)),
    keys[sort.key] ?? ((i) => i.ref),
    sort.desc,
  );
}

const byDriver = (/** @type {{ driver: string }} */ o, /** @type {string} */ value) =>
  o.driver.toLowerCase() === value;

/** The terms a volume search knows, by key. @type {Record<string, (v: Volume, value: string) => boolean>} */
export const VOLUME_TERMS = {
  is: (v, value) => (value === "anonymous" ? v.anonymous : !v.anonymous),
  project: inProject,
  stack: inProject,
  driver: byDriver,
};

/** The terms a network search knows, by key. @type {Record<string, (n: Network, value: string) => boolean>} */
export const NETWORK_TERMS = {
  is: (n, value) => (value === "builtin" ? n.builtin : value === "internal" && n.internal),
  project: inProject,
  stack: inProject,
  driver: byDriver,
};

/** The terms each list's search knows; Compose projects are searched by words alone. */
export const TERMS = /** @type {Record<string, Record<string, Function>>} */ ({
  containers: CONTAINER_TERMS,
  compose: {},
  images: IMAGE_TERMS,
  volumes: VOLUME_TERMS,
  networks: NETWORK_TERMS,
});

/** @param {Volume[]} list @param {string} text @param {Sort} sort */
export function viewVolumes(list, text, sort) {
  const query = parseQuery(text);
  const shown = list.filter((v) =>
    matches(query, VOLUME_TERMS, v, `${v.name} ${v.driver} ${v.project}`),
  );
  return sortBy(shown, (v) => `${v.anonymous ? 1 : 0}${v.name}`, sort.desc);
}

/** @param {Network[]} list @param {string} text @param {Sort} sort */
export function viewNetworks(list, text, sort) {
  const query = parseQuery(text);
  const shown = list.filter((n) =>
    matches(query, NETWORK_TERMS, n, `${n.name} ${n.driver} ${n.scope} ${n.project}`),
  );
  return sortBy(shown, (n) => `${n.builtin ? 0 : 1}${n.name}`, sort.desc);
}

/** The sort after `key` in a list's sorts, back to the first after the last. */
export function nextSort(/** @type {string} */ list, /** @type {Sort} */ sort) {
  const keys = SORTS[list] ?? NAME_SORTS;
  const at = keys.indexOf(sort.key);
  return { key: keys[(at + 1) % keys.length] ?? "name", desc: false };
}

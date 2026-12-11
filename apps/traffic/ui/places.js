// Where an address is, from the databases the person brought: a country, a region and a city where the
// file knows them, a position, and the network that owns the address. Looked up on this computer only,
// a range of the file at a time; each address once, until the files in use change.
import { addressBytes, inAny } from "./zones.js";

/** What an address in a range that is nobody's place answers: the file is not read for it. */
export const NOT_LOOKED_UP = "not looked up";

/** How many answers are kept; the oldest goes first. */
const KEEP = 20_000;

/** Ranges that are no place: this computer, private networks, multicast and those set aside. */
const RESERVED = /** @type {Array<[string, number]>} */ ([
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.168.0.0", 16],
  ["224.0.0.0", 4],
  ["240.0.0.0", 4],
  ["::", 128],
  ["::1", 128],
  ["fc00::", 7],
  ["fe80::", 10],
  ["ff00::", 8],
]);

/**
 * What a file answers for an address. Each field is there only when the file holds it.
 * @typedef {{ country?: string, region?: string, city?: string, lat?: number, lon?: number,
 *   accuracy?: number, network?: { number: number, organisation?: string } }} Place
 * @typedef {Place | null | typeof NOT_LOOKED_UP} Answer
 * @typedef {{ lookup(address: number[]): Promise<unknown> }} Db
 */

/** The names the usual databases give a language: theirs for Chinese is `zh-CN`. */
const NAMED = /** @type {Record<string, string>} */ ({ zh: "zh-CN" });

/** A name in the desk's language when the file has it, else in English. */
function nameOf(/** @type {any} */ names, /** @type {string} */ language) {
  const name = names?.[NAMED[language] ?? language] ?? names?.en;
  return typeof name === "string" && name !== "" ? name : undefined;
}

const isNumber = (/** @type {unknown} */ n) => typeof n === "number" && Number.isFinite(n);

/**
 * A place from a file's records: the place file's and the network file's, which may be one.
 * @param {any} where @param {any} owner @param {string} language @returns {Place | null}
 */
export function placeOf(where, owner, language) {
  /** @type {Place} */
  const place = {};
  const country =
    where?.country?.iso_code ?? where?.registered_country?.iso_code ?? where?.country_code;
  if (typeof country === "string" && /^[A-Z]{2}$/i.test(country))
    place.country = country.toUpperCase();
  const region = nameOf(where?.subdivisions?.[0]?.names, language);
  if (region) place.region = region;
  const city = nameOf(where?.city?.names, language);
  if (city) place.city = city;
  const { latitude, longitude, accuracy_radius: accuracy } = where?.location ?? {};
  if (isNumber(latitude) && isNumber(longitude))
    Object.assign(place, { lat: latitude, lon: longitude });
  if (isNumber(accuracy)) place.accuracy = accuracy;
  const number =
    owner?.autonomous_system_number ?? Number(/^AS(\d+)$/i.exec(owner?.asn ?? "")?.[1]);
  const organisation = owner?.autonomous_system_organization ?? owner?.as_name;
  if (Number.isSafeInteger(number) && number > 0)
    place.network = { number, ...(typeof organisation === "string" ? { organisation } : {}) };
  return Object.keys(place).length > 0 ? place : null;
}

/**
 * @param {{ language: () => string, log?: (level: string, message: string, fields?: object) => void }} deps
 */
export function createPlaces({ language, log = () => {} }) {
  /** @type {{ places: Db | null, networks: Db | null }} */
  let using = { places: null, networks: null };
  /** Each address's answer, or the lookup under way. @type {Map<string, { found: Promise<Answer>, answer?: Answer, done: boolean }>} */
  let kept = new Map();
  /** @type {Set<() => void>} */
  const heard = new Set();
  let telling = false;

  function tell() {
    if (telling) return;
    telling = true;
    queueMicrotask(() => {
      telling = false;
      for (const hear of heard) hear();
    });
  }

  /** @param {number[]} bytes @returns {Promise<Answer>} */
  async function read(bytes) {
    const { places, networks } = using;
    /** @param {Db | null} db */
    async function record(db) {
      if (!db) return null;
      try {
        return await db.lookup(bytes);
      } catch (error) {
        log("warn", "a lookup failed", { why: String(error) });
        return null;
      }
    }
    const where = await record(places);
    const owner = networks === places ? where : await record(networks);
    return placeOf(where, owner, language());
  }

  /** @param {string} address */
  function entry(address) {
    const had = kept.get(address);
    if (had) {
      kept.delete(address);
      kept.set(address, had);
      return had;
    }
    const bytes = addressBytes(address);
    const none = !using.places && !using.networks;
    /** @type {{ found: Promise<Answer>, answer?: Answer, done: boolean }} */
    const one = { found: Promise.resolve(null), done: false };
    if (!bytes || inAny(address, RESERVED))
      Object.assign(one, { answer: NOT_LOOKED_UP, done: true });
    else if (none) Object.assign(one, { answer: null, done: true });
    if (one.done) one.found = Promise.resolve(/** @type {Answer} */ (one.answer));
    else {
      const into = kept;
      one.found = read(bytes ?? []);
      one.found.then((answer) => {
        Object.assign(one, { answer, done: true });
        if (into === kept) tell();
      });
    }
    kept.set(address, one);
    if (kept.size > KEEP) kept.delete(/** @type {string} */ (kept.keys().next().value));
    return one;
  }

  return {
    /** Use these files, or none; what was looked up before is forgotten. @param {typeof using} files */
    use(files) {
      using = { ...files };
      kept = new Map();
      tell();
    },
    /** Whether a file answers places, networks. */
    has: () => ({ places: using.places !== null, networks: using.networks !== null }),
    /** @param {string} address @returns {Promise<Answer>} */
    lookup: (address) => entry(address).found,
    /** The answer when it is known; undefined while it is looked up, and the page is told when it is. */
    known(/** @type {string} */ address) {
      const one = entry(address);
      return one.done ? one.answer : undefined;
    },
    /** The desk's language changed: names are read again. */
    restyle() {
      kept = new Map();
      tell();
    },
    /** Hear when answers come or the files change. @param {() => void} hear */
    on(hear) {
      heard.add(hear);
      return () => heard.delete(hear);
    },
  };
}

// The records, kept as one JSON file for each model file and its load settings. A file that cannot be
// read here (cut short, another version's, edited by hand) is left as it is and counts for nothing.
import { HOME } from "../store.js";
import { sameFile, sameSettings, sha256 } from "./identity.js";

/**
 * @typedef {import("./identity.js").Identity} Identity
 * @typedef {import("./identity.js").Settings} Settings
 * @typedef {{
 *   id: string,
 *   tokens: number,
 *   generated: number,
 *   firstTokenMs: number,
 *   promptPerSecond: number,
 *   generationPerSecond: number,
 * }} Prompt
 * @typedef {{
 *   at: string,
 *   outcome: "done" | "stopped",
 *   engine: { name: string, version: string | null },
 *   estimateBytes: number,
 *   loadMs: number | null,
 *   prompts: Prompt[],
 *   memory: {
 *     peakBytes: number | null,
 *     lowestFreeBytes: number | null,
 *     pressure: string | null,
 *   },
 *   contextTokens: number | null,
 *   gpu: { layers: number, of: number } | null,
 *   conditions: {
 *     power: string | null,
 *     thermalBefore: string | null,
 *     thermalAfter: string | null,
 *     os: string | null,
 *   },
 * }} Record What was measured, as record.schema.json has it; null is what could not be read.
 * @typedef {Identity & { name: string, file: string, quant: string | null }} Model
 * @typedef {{ version: 1, model: Model, settings: Settings, records: Record[] }} Kept
 */

export const FOLDER = `${HOME}/measurements`;
const VERSION = 1;
/** How many names a file's records are looked for under when others' files hold the first ones. */
const NAMES = 9;
/** An estimate is corrected by this many measurements or more. */
const ENOUGH = 3;

const isNumber = (/** @type {unknown} */ x) => typeof x === "number" && Number.isFinite(x);
const orNull = (/** @type {unknown} */ x) => x === null || isNumber(x);

/** @param {any} r */
const isRecord = (r) =>
  Number.isFinite(Date.parse(r?.at)) &&
  (r.outcome === "done" || r.outcome === "stopped") &&
  typeof r.engine?.name === "string" &&
  isNumber(r.estimateBytes) &&
  r.estimateBytes > 0 &&
  r.memory &&
  orNull(r.memory.peakBytes) &&
  Array.isArray(r.prompts) &&
  (r.outcome === "stopped" || r.prompts.length > 0) &&
  r.prompts.every(
    (/** @type {any} */ p) => isNumber(p?.promptPerSecond) && isNumber(p.generationPerSecond),
  );

/** @param {any} value @returns {value is Kept} */
const isKept = (value) =>
  value?.version === VERSION &&
  typeof value.model?.name === "string" &&
  typeof value.model.file === "string" &&
  typeof value.model.hash === "string" &&
  isNumber(value.model.size) &&
  isNumber(value.settings?.ctx) &&
  Array.isArray(value.records) &&
  value.records.every(isRecord);

/** @param {{ bridge: import("../net.js").Bridge, readJson(path: string): Promise<any>, writeJson(path: string, value: unknown): Promise<unknown> }} store */
export function createRecords(store) {
  /** @param {string} name @returns {Promise<any>} undefined when there is no such file, null when it cannot be read */
  const open = (name) => store.readJson(`${FOLDER}/${name}`).catch(() => null);

  return {
    /** Everything kept. @returns {Promise<Kept[]>} */
    async read() {
      const scope = { permission: "fs:read", paths: [`${HOME}/**`] };
      const answer = await store.bridge
        .call("fs.list", { path: FOLDER, scope })
        .catch(() => undefined);
      const names = (answer?.entries ?? [])
        .filter((/** @type {any} */ e) => e.kind === "file" && e.name.endsWith(".json"))
        .map((/** @type {any} */ e) => e.name)
        .sort();
      return (await Promise.all(names.map(open))).filter(isKept);
    },

    /** Add a record to those of its file and settings. @param {Model} model @param {Settings} settings @param {Record} record */
    async keep(model, settings, record) {
      const of = await sha256(new TextEncoder().encode(JSON.stringify(settings)));
      const base = `${model.hash.slice(0, 16)}-${of.slice(0, 8)}`;
      for (let n = 1; n <= NAMES; n++) {
        const name = `${base}${n === 1 ? "" : `-${n}`}.json`;
        const found = await open(name);
        const own =
          isKept(found) && sameFile(found.model, model) && sameSettings(settings, found.settings);
        // Another file's, or one that cannot be read here: it stays.
        if (found !== undefined && !own) continue;
        const records = [...(own ? found.records : []), record];
        await store.writeJson(`${FOLDER}/${name}`, { version: VERSION, model, settings, records });
        return;
      }
      throw new Error(`The files named ${base} in ${FOLDER} cannot be read.`);
    },
  };
}

/** Newest first. @param {{ at: string }} a @param {{ at: string }} b */
const byAge = (a, b) => Date.parse(b.at) - Date.parse(a.at);

/** The newest record of a file with these settings. @param {Kept[]} kept @param {Identity} file @param {Settings} settings */
export const newestOf = (kept, file, settings) =>
  kept
    .filter((k) => sameFile(k.model, file) && sameSettings(settings, k.settings))
    .flatMap((k) => k.records)
    .reverse()
    .sort(byAge)[0];

/** Every record with its file and settings, newest first. @param {Kept[]} kept */
export const rowsOf = (kept) =>
  kept
    .flatMap(({ model, settings, records }) =>
      records.map((record) => ({ model, settings, record })),
    )
    .reverse()
    .sort((a, b) => byAge(a.record, b.record));

/** The middle one, or the mean of the two in the middle. @param {number[]} values */
export function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const at = sorted.length >> 1;
  const high = sorted[at] ?? Number.NaN;
  return sorted.length % 2 ? high : (high + (sorted[at - 1] ?? Number.NaN)) / 2;
}

/**
 * What an estimate is multiplied by: the median of measured over estimated memory on this computer,
 * and how many measurements it rests on. Fewer than three change nothing.
 * @param {Kept[]} kept @param {string} engine
 */
export function correctionOf(kept, engine) {
  const errors = kept
    .flatMap((k) => k.records)
    .filter((r) => r.outcome === "done" && r.engine.name === engine && r.memory.peakBytes)
    .map((r) => Number(r.memory.peakBytes) / r.estimateBytes);
  return { factor: errors.length >= ENOUGH ? median(errors) : 1, count: errors.length };
}

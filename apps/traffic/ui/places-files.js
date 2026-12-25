// The databases of places in use: files under ~/.endue/traffic/places, which one answers places and which
// networks (one file may do both), kept as one value in the app's store so that no file is rewritten. A
// file is used only once it reads correctly; one that is replaced or removed goes to the Trash (ADR 0125).
import { openMmdb } from "./mmdb.js";
import catalog from "./place-sources.json" with { type: "json" };
import { placeOf } from "./places.js";

const HOME = "~/.endue/traffic";
export const FOLDER = `${HOME}/places`;
const READ = { permission: "fs:read", paths: [`${HOME}/**`] };
const WRITE = { permission: "fs:write", paths: [`${HOME}/**`] };
const KEY = "places";
/** How many bytes one write carries: a multiple of 3, so that each part is whole base64. */
const PART = 3 * 1024 * 1024;
export const KINDS = /** @type {const} */ (["places", "networks"]);

/**
 * @typedef {"places" | "networks"} Kind
 * @typedef {{ path: string, holds: Kind[], type: string, built: number, description: string,
 *   source?: string, licence?: string, attribution?: string, brought: "downloaded" | "chosen" }} Used
 * @typedef {{ places?: Used, networks?: Used }} InUse
 * @typedef {{ call(method: string, params?: any): Promise<any> }} Bridge
 */

export function toBase64(/** @type {Uint8Array} */ bytes) {
  let text = "";
  for (let at = 0; at < bytes.length; at += 0x8000)
    text += String.fromCharCode(...bytes.subarray(at, at + 0x8000));
  return btoa(text);
}

export function fromBase64(/** @type {string} */ text) {
  const raw = atob(text);
  const bytes = new Uint8Array(raw.length);
  for (let at = 0; at < raw.length; at++) bytes[at] = raw.charCodeAt(at);
  return bytes;
}

/** Bytes in memory as a source. @param {Uint8Array} bytes @returns {import("./mmdb.js").Source} */
export const memorySource = (bytes) => ({
  size: bytes.length,
  read: async (offset, length) => bytes.subarray(offset, offset + length),
});

/**
 * A file as a source of ranges: each read is one `fs.read` with an offset and a length.
 * @param {Bridge} bridge @param {string} path @param {object} scope
 * @returns {Promise<import("./mmdb.js").Source>}
 */
export async function fileSource(bridge, path, scope) {
  const ranged = (/** @type {number} */ offset, /** @type {number} */ length) =>
    bridge.call("fs.read", { path, encoding: "base64", offset, length, scope });
  const { size } = await ranged(0, 0);
  return {
    size,
    read: async (offset, length) => fromBase64((await ranged(offset, length)).content),
  };
}

/** Who made a database of this type, as `sources.json` knows it. @param {string} type */
export function creditOf(type) {
  const source = catalog.sources.find((one) => type.startsWith(one.type));
  const maker = source ?? catalog.makers.find((one) => type.startsWith(one.type));
  return {
    ...(source ? { source: source.id } : {}),
    ...(maker ? { licence: maker.licence, attribution: maker.attribution } : {}),
  };
}

/**
 * A database opened and asked what it holds; refused with a code when it is none Traffic can read.
 * @param {import("./mmdb.js").Source} source
 */
export async function check(source) {
  const opened = await openMmdb(source);
  if ("refused" in opened) return opened;
  const { db } = opened;
  try {
    const records = await db.first(4);
    /** @type {Kind[]} */
    const holds = [];
    const placed = records.map((one) => placeOf(one, null, "en"));
    if (placed.some((one) => one && (one.country || one.lat !== undefined))) holds.push("places");
    if (records.some((one) => placeOf(null, one, "en")?.network)) holds.push("networks");
    if (holds.length === 0) return { refused: /** @type {const} */ ("empty") };
    return { db, holds };
  } catch {
    return { refused: /** @type {const} */ ("damaged") };
  }
}

const isUsed = (/** @type {any} */ one) =>
  typeof one?.path === "string" && one.path.startsWith(`${FOLDER}/`) && Array.isArray(one.holds);

/**
 * @param {{ bridge: Bridge, places: ReturnType<typeof import("./places.js").createPlaces>,
 *   log: (level: string, message: string, fields?: object) => void }} deps
 */
export function createPlaceFiles({ bridge, places, log }) {
  const state = {
    /** @type {InUse} */
    using: {},
    /** What the last file brought was refused for, or what went wrong.
     * @type {{ code: string, error?: unknown } | null} */
    problem: null,
    busy: false,
  };
  /** @type {Set<() => void>} */
  const heard = new Set();
  const tell = () => {
    for (const hear of heard) hear();
  };

  /** Open the files in use and hand them to the lookups. */
  async function open(/** @type {InUse} */ using) {
    /** @type {Map<string, any>} */
    const dbs = new Map();
    for (const used of new Set(KINDS.map((kind) => using[kind]?.path))) {
      if (!used) continue;
      const opened = await fileSource(bridge, used, READ).then(check, () => ({ refused: "lost" }));
      if ("db" in opened) dbs.set(used, opened.db);
      else log("warn", "a database in use cannot be read", { path: used, code: opened.refused });
    }
    const kept = /** @type {InUse} */ ({});
    for (const kind of KINDS) {
      const used = using[kind];
      if (used && dbs.has(used.path)) kept[kind] = used;
    }
    const dbOf = (/** @type {Kind} */ kind) => dbs.get(kept[kind]?.path ?? "") ?? null;
    places.use({ places: dbOf("places"), networks: dbOf("networks") });
    state.using = kept;
    return KINDS.some((kind) => using[kind] && !kept[kind]);
  }

  async function save() {
    await bridge.call("store.set", { key: KEY, value: { v: 1, ...state.using } });
  }

  /** Files no kind uses go to the Trash. @param {string[]} paths */
  async function trash(paths) {
    const used = new Set(KINDS.map((kind) => state.using[kind]?.path));
    for (const path of new Set(paths))
      if (!used.has(path))
        await bridge.call("fs.trash", { path, scope: WRITE }).catch((error) => {
          log("warn", "a database could not go to the Trash", { path, why: String(error) });
        });
  }

  /** A name in the folder for a file of these kinds and this build date, one not taken. */
  async function nameFor(/** @type {Kind[]} */ holds, /** @type {number} */ built) {
    const listed = await bridge
      .call("fs.list", { path: FOLDER, scope: READ })
      .then(({ entries }) => entries.map((/** @type {{ name: string }} */ one) => one.name))
      .catch(() => []);
    const stem = `${holds.join("-")}-${new Date(built).toISOString().slice(0, 10)}`;
    for (let n = 1; ; n++) {
      const name = `${stem}${n > 1 ? `-${n}` : ""}.mmdb`;
      if (!listed.includes(name)) return `${FOLDER}/${name}`;
    }
  }

  /**
   * Put a file that read correctly in use for what it holds, and send what it replaces to the Trash.
   * @param {string} path @param {{ holds: Kind[], db: any }} checked @param {Partial<Used>} more
   */
  async function adopt(path, { holds }, more) {
    const reopened = await fileSource(bridge, path, READ).then(check, () => ({ refused: "lost" }));
    if (!("db" in reopened))
      throw Object.assign(new Error("the copy cannot be read"), { code: reopened.refused });
    const { metadata } = reopened.db;
    /** @type {Used} */
    const used = {
      ...{
        path,
        holds,
        type: metadata.type,
        built: metadata.built,
        description: metadata.description,
      },
      ...creditOf(metadata.type),
      brought: "chosen",
      ...more,
    };
    const before = KINDS.map((kind) => state.using[kind]?.path).filter((one) => one !== undefined);
    const using = { ...state.using };
    for (const kind of holds) using[kind] = used;
    await open(using);
    await save();
    await trash(/** @type {string[]} */ (before));
  }

  /** Run one change to the files, saying what came of it. @param {() => Promise<void>} work */
  async function change(work) {
    state.busy = true;
    state.problem = null;
    tell();
    try {
      await work();
    } catch (error) {
      const code = /** @type {{ code?: string }} */ (error)?.code ?? "failed";
      state.problem = { code, error };
      log("warn", "a database was not taken", { why: String(error) });
    } finally {
      state.busy = false;
      tell();
    }
  }

  const refuse = (/** @type {string} */ code) => Object.assign(new Error(code), { code });

  return {
    state,
    on: (/** @type {() => void} */ hear) => heard.add(hear),
    /** The person has read what went wrong. */
    settle() {
      state.problem = null;
      tell();
    },
    /** Read which files are in use, and open them. */
    async load() {
      const { value } = await bridge.call("store.get", { key: KEY }).catch(() => ({}));
      /** @type {InUse} */
      const using = {};
      for (const kind of KINDS)
        if (value?.v === 1 && isUsed(value[kind])) using[kind] = value[kind];
      if (await open(using)) {
        state.problem = { code: "lost" };
        await save();
      }
      tell();
    },
    /** The person picks a file: it is read under the dialog's grant, then copied in. */
    choose: (/** @type {string} */ title) =>
      change(async () => {
        const picked = await bridge.call("dialog.open", {
          ...{ title, kind: "files", multiple: false },
          filters: [{ name: "MaxMind DB", extensions: ["mmdb"] }],
        });
        const [from] = picked?.cancelled ? [] : (picked?.paths ?? []);
        if (!from) return;
        const theirs = { permission: "fs:read", paths: [from] };
        const checked = await fileSource(bridge, from, theirs).then(check, () => ({
          refused: "unreadable",
        }));
        if (!("db" in checked)) throw refuse(checked.refused);
        const to = await nameFor(checked.holds, checked.db.metadata.built);
        await bridge
          .call("fs.mkdir", { path: FOLDER, parents: true, scope: WRITE })
          .catch(() => {});
        await bridge.call("fs.copy", { from, to, scope: WRITE, fromScope: theirs });
        await adopt(to, checked, { brought: "chosen" });
      }),
    /**
     * Bytes a download brought: used only when they read correctly, written under a new name in parts
     * (the first creates the file, the rest append, so no part is kept as a version).
     * @param {Uint8Array} bytes @param {string} source the id in `sources.json`
     */
    accept: (bytes, source) =>
      change(async () => {
        const checked = await check(memorySource(bytes));
        if (!("db" in checked)) throw refuse(checked.refused);
        const path = await nameFor(checked.holds, checked.db.metadata.built);
        for (let at = 0; at < bytes.length || at === 0; at += PART) {
          const content = toBase64(bytes.subarray(at, at + PART));
          const first = at === 0 ? { createDirs: true } : { append: true };
          await bridge.call("fs.write", {
            path,
            content,
            encoding: "base64",
            scope: WRITE,
            ...first,
          });
        }
        await adopt(path, checked, { brought: "downloaded", source });
      }),
    /** Stop using a file; it goes to the Trash. @param {string} path */
    remove: (path) =>
      change(async () => {
        const using = { ...state.using };
        for (const kind of KINDS) if (using[kind]?.path === path) delete using[kind];
        await open(using);
        await save();
        await trash([path]);
      }),
  };
}

// What an import would do (PG-15), before anything is kept: each entry of the file against the
// connections here. The same id is a change (ticked, naming the fields that change) or already here
// (skipped); a name another connection here has is taken (unticked; ticked, it is added under a
// free name); the rest are added. The kept connections follow the ticks: a change keeps this
// computer's keychain choice and its startup script (PG-12) when the file's fields still pass its
// guards, and every name stays unique. No DOM.

import { normalize } from "../../connections.js";
import { chosen, withChoice } from "../../keychain.js";
import { t } from "../../strings/index.js";
import { entryOf, FIELDS } from "./file.js";

/**
 * @typedef {import("../../engines/common.js").Connection} Connection
 * @typedef {import("./file.js").Entry} Entry
 * @typedef {"add" | "change" | "same" | "taken"} Kind
 * @typedef {{ conn: Connection, kind: Kind, was: string, changes: string[], notes: string[], ticked: boolean }} Row
 *   `was` is the name of the connection here it meets (by id, or by name when taken).
 */

const LABELS = /** @type {Record<string, string>} */ ({
  get ssl() {
    return t("features.connectionsFile.plan.ssl");
  },
  get sslCa() {
    return t("features.connectionsFile.plan.caFile");
  },
  get sslCert() {
    return t("features.connectionsFile.plan.certificateFile");
  },
  get sslKey() {
    return t("features.connectionsFile.plan.keyFile");
  },
  get tag() {
    return t("features.connectionsFile.plan.environment");
  },
  get readOnly() {
    return t("features.connectionsFile.plan.readOnly");
  },
  get color() {
    return t("features.connectionsFile.plan.colour");
  },
  get searchPath() {
    return t("features.connectionsFile.plan.searchPath");
  },
  get timeZone() {
    return t("features.connectionsFile.plan.timeZone");
  },
  get lockTimeout() {
    return t("features.connectionsFile.plan.lockTimeout");
  },
  get idleTimeout() {
    return t("features.connectionsFile.plan.idleInTransactionTimeout");
  },
  get applicationName() {
    return t("features.connectionsFile.plan.applicationName");
  },
});
const lower = (/** @type {string} */ name) => name.toLowerCase();

/**
 * @param {Connection[]} local
 * @param {Entry[]} entries
 * @returns {Row[]}
 */
export function planImport(local, entries) {
  return entries.map(({ conn, notes }) => {
    const here = local.find((c) => c.id === conn.id);
    if (here) {
      const before = entryOf(here);
      const after = entryOf(conn);
      const changes = FIELDS.filter((k) => k !== "id" && before[k] !== after[k]).map(
        (k) => LABELS[k] ?? k,
      );
      const kind = changes.length ? "change" : "same";
      return { conn, kind, was: here.name, changes, notes, ticked: changes.length > 0 };
    }
    const taken = local.find((c) => lower(c.name) === lower(conn.name));
    if (taken) return { conn, kind: "taken", was: taken.name, changes: [], notes, ticked: false };
    return { conn, kind: "add", was: "", changes: [], notes, ticked: true };
  });
}

/** A file never carries a startup script: the one this computer keeps stays, while it passes the
 * guards of the connection the file makes (a write on one now read-only or production does not). */
function withStartup(/** @type {Connection} */ conn, /** @type {string} */ startup) {
  try {
    return normalize({ ...conn, startup });
  } catch {
    return conn;
  }
}

/** `name`, or `name (2)`, `name (3)` … when it is taken; at most 80 characters. */
export function freeName(/** @type {string} */ name, /** @type {Set<string>} */ taken) {
  if (!taken.has(lower(name))) return name;
  for (let n = 2; ; n++) {
    const suffix = ` (${n})`;
    const next = `${name.slice(0, 80 - suffix.length)}${suffix}`;
    if (!taken.has(lower(next))) return next;
  }
}

/**
 * The connections the ticked rows keep, in the file's order, each with its row's index.
 * @param {Connection[]} local
 * @param {Row[]} rows
 * @param {Iterable<number>} ticks
 * @returns {{ index: number, conn: Connection }[]}
 */
export function applyImport(local, rows, ticks) {
  const ticked = new Set(ticks);
  const use = rows.flatMap((row, index) =>
    ticked.has(index) && row.kind !== "same" ? [{ row, index }] : [],
  );
  const replaced = new Set(use.filter((u) => u.row.kind === "change").map((u) => u.row.conn.id));
  const taken = new Set(local.filter((c) => !replaced.has(c.id)).map((c) => lower(c.name)));
  return use.map(({ row, index }) => {
    const here = local.find((c) => c.id === row.conn.id);
    const kept = here?.startup ? withStartup(row.conn, here.startup) : row.conn;
    const conn = here ? withChoice(kept, chosen(here)) : withChoice(row.conn, false);
    const name = freeName(conn.name, taken);
    taken.add(lower(name));
    return { index, conn: name === conn.name ? conn : { ...conn, name } };
  });
}

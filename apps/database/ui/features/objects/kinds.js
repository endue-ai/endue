import { t } from "../../strings/index.js";

// What each engine can do to each kind of object from the explorer (PG-52): a row per kind, with
// the word its DDL names it by, the catalog its dependents are read from (PostgreSQL's pg_depend),
// whether it is named on its table (a trigger, a constraint) or by its arguments (a routine), and
// the operations it takes. A kind the explorer learns later (PG-50) joins with one row; the
// statements (sql-postgres.js, sql-other.js) are written from these fields alone. Pure.

/**
 * @typedef {"rename" | "move" | "owner" | "comment" | "drop" | "truncate" | "refresh" | "enable" | "source" | "generate"} Op
 * @typedef {"apply"} ApplyOp The source edited in a console, run (source.js).
 * @typedef {{
 *   word: string, label: string, catalog?: string, on?: boolean, routine?: boolean,
 *   constraint?: boolean, ops: readonly Op[],
 * }} KindSql
 *   `word` is what DDL calls it (`MATERIALIZED VIEW`); `label` how it is said; `catalog` the system
 *   catalog its row is in, for its dependents; `on` that its name is its table's (`t ON s.tab`);
 *   `routine` that it is named by its arguments; `constraint` that ALTER TABLE renames and drops it.
 * @typedef {{ kind: string, schema: string, name: string, table?: string, ident?: string, owned?: boolean }} Target
 *   An object (`table`, `function`, `schema` ...) or a table's part (`index`, `trigger`, a
 *   constraint's kind) by its schema and name; `table` the table a part is on; `ident` a routine's
 *   oid; `owned` an index a constraint owns.
 */

const RELATION = ["rename", "move", "owner", "comment", "drop"];
const constraint = (/** @type {string} */ says) => ({
  word: "CONSTRAINT",
  get label() {
    return t(says);
  },
  catalog: "pg_constraint",
  on: true,
  constraint: true,
  ops: /** @type {Op[]} */ (["rename", "comment", "drop"]),
});
const routine = (/** @type {string} */ word, /** @type {string} */ says) => ({
  word,
  get label() {
    return t(says);
  },
  catalog: "pg_proc",
  routine: true,
  ops: /** @type {Op[]} */ (["source", ...RELATION, "generate"]),
});

/** PostgreSQL's kinds. */
const POSTGRES = /** @type {Record<string, KindSql>} */ ({
  table: {
    word: "TABLE",
    get label() {
      return t("features.objects.kinds.table");
    },
    catalog: "pg_class",
    ops: [...RELATION, "truncate", "generate"],
  },
  "foreign table": {
    word: "FOREIGN TABLE",
    get label() {
      return t("features.objects.kinds.foreignTable");
    },
    catalog: "pg_class",
    ops: [...RELATION, "generate"],
  },
  view: {
    word: "VIEW",
    get label() {
      return t("features.objects.kinds.view");
    },
    catalog: "pg_class",
    ops: ["source", ...RELATION, "generate"],
  },
  "materialized view": {
    word: "MATERIALIZED VIEW",
    get label() {
      return t("features.objects.kinds.materializedView");
    },
    catalog: "pg_class",
    ops: ["refresh", "source", ...RELATION, "generate"],
  },
  sequence: {
    word: "SEQUENCE",
    get label() {
      return t("features.objects.kinds.sequence");
    },
    catalog: "pg_class",
    ops: RELATION,
  },
  function: routine("FUNCTION", "features.objects.kinds.function"),
  procedure: routine("PROCEDURE", "features.objects.kinds.procedure"),
  index: {
    word: "INDEX",
    get label() {
      return t("features.objects.kinds.index");
    },
    catalog: "pg_class",
    ops: ["rename", "comment", "drop"],
  },
  trigger: {
    word: "TRIGGER",
    get label() {
      return t("features.objects.kinds.trigger");
    },
    catalog: "pg_trigger",
    on: true,
    ops: ["source", "enable", "rename", "comment", "drop"],
  },
  "primary key": constraint("features.objects.kinds.primaryKey"),
  unique: constraint("features.objects.kinds.uniqueConstraint"),
  check: constraint("features.objects.kinds.checkConstraint"),
  exclusion: constraint("features.objects.kinds.exclusionConstraint"),
  "foreign key": constraint("features.objects.kinds.foreignKey"),
  constraint: constraint("features.objects.kinds.constraint"),
  schema: {
    word: "SCHEMA",
    get label() {
      return t("features.objects.kinds.schema");
    },
    catalog: "pg_namespace",
    ops: ["rename", "owner", "comment", "drop"],
  },
});

/** MySQL's and MariaDB's: what their DDL can say of each. */
const MYSQL = /** @type {Record<string, KindSql>} */ ({
  table: {
    word: "TABLE",
    get label() {
      return t("features.objects.kinds.table");
    },
    ops: ["rename", "move", "comment", "drop", "truncate", "generate"],
  },
  view: {
    word: "VIEW",
    get label() {
      return t("features.objects.kinds.view");
    },
    ops: ["source", "rename", "drop", "generate"],
  },
  sequence: {
    word: "SEQUENCE",
    get label() {
      return t("features.objects.kinds.sequence");
    },
    ops: ["rename", "drop"],
  },
  function: {
    word: "FUNCTION",
    get label() {
      return t("features.objects.kinds.function");
    },
    ops: ["comment", "drop", "generate"],
  },
  procedure: {
    word: "PROCEDURE",
    get label() {
      return t("features.objects.kinds.procedure");
    },
    ops: ["comment", "drop", "generate"],
  },
  event: {
    word: "EVENT",
    get label() {
      return t("features.objects.kinds.event");
    },
    ops: ["rename", "drop"],
  },
  index: {
    word: "INDEX",
    get label() {
      return t("features.objects.kinds.index");
    },
    on: true,
    ops: ["rename", "drop"],
  },
  trigger: {
    word: "TRIGGER",
    get label() {
      return t("features.objects.kinds.trigger");
    },
    ops: ["drop"],
  },
  "primary key": {
    word: "PRIMARY KEY",
    get label() {
      return t("features.objects.kinds.primaryKey");
    },
    on: true,
    ops: ["drop"],
  },
  unique: {
    word: "INDEX",
    get label() {
      return t("features.objects.kinds.uniqueConstraint");
    },
    on: true,
    ops: ["drop"],
  },
  check: {
    word: "CHECK",
    get label() {
      return t("features.objects.kinds.checkConstraint");
    },
    on: true,
    ops: ["drop"],
  },
  "foreign key": {
    word: "FOREIGN KEY",
    get label() {
      return t("features.objects.kinds.foreignKey");
    },
    on: true,
    ops: ["drop"],
  },
});

/** SQLite's: a table renamed, dropped or emptied; a view, an index and a trigger dropped. */
const SQLITE = /** @type {Record<string, KindSql>} */ ({
  table: {
    word: "TABLE",
    get label() {
      return t("features.objects.kinds.table");
    },
    ops: ["rename", "drop", "truncate", "generate"],
  },
  view: {
    word: "VIEW",
    get label() {
      return t("features.objects.kinds.view");
    },
    ops: ["source", "drop", "generate"],
  },
  index: {
    word: "INDEX",
    get label() {
      return t("features.objects.kinds.index");
    },
    ops: ["drop"],
  },
  trigger: {
    word: "TRIGGER",
    get label() {
      return t("features.objects.kinds.trigger");
    },
    ops: ["drop"],
  },
});

/** @type {Record<import("../../engines/common.js").EngineId, Record<string, KindSql>>} */
export const KINDS = { postgresql: POSTGRES, mysql: MYSQL, sqlite: SQLITE };

export const ENGINE_NAMES = { postgresql: "PostgreSQL", mysql: "MySQL", sqlite: "SQLite" };

/** What the menu calls each operation, and the message its dialog's title and its status line say. */
export const OPS = /** @type {const} */ ({
  source: {
    get label() {
      return t("features.objects.kinds.editTheSource");
    },
    asks: "features.objects.kinds.editTheSourceOf",
    done: "features.objects.kinds.openedTheSourceOf",
  },
  refresh: {
    get label() {
      return t("features.objects.kinds.refresh");
    },
    asks: "features.objects.kinds.refreshObject",
    done: "features.objects.kinds.refreshed",
  },
  enable: {
    get label() {
      return t("features.objects.kinds.enableOrDisable");
    },
    asks: "features.objects.kinds.enableOrDisableObject",
    done: "features.objects.kinds.changed",
  },
  rename: {
    get label() {
      return t("features.objects.kinds.rename");
    },
    asks: "features.objects.kinds.renameObject",
    done: "features.objects.kinds.renamed",
  },
  move: {
    get label() {
      return t("features.objects.kinds.moveToAnotherSchema");
    },
    asks: "features.objects.kinds.moveObject",
    done: "features.objects.kinds.moved",
  },
  owner: {
    get label() {
      return t("features.objects.kinds.changeTheOwner");
    },
    asks: "features.objects.kinds.changeTheOwnerOf",
    done: "features.objects.kinds.changedTheOwnerOf",
  },
  comment: {
    get label() {
      return t("features.objects.kinds.comment");
    },
    asks: "features.objects.kinds.commentObject",
    done: "features.objects.kinds.commented",
  },
  truncate: {
    get label() {
      return t("features.objects.kinds.truncate");
    },
    asks: "features.objects.kinds.truncateObject",
    done: "features.objects.kinds.truncated",
  },
  drop: {
    get label() {
      return t("features.objects.kinds.drop");
    },
    asks: "features.objects.kinds.dropObject",
    done: "features.objects.kinds.dropped",
  },
  generate: {
    get label() {
      return t("features.objects.kinds.generateSql");
    },
    asks: "features.objects.kinds.generateSqlFor",
    done: "features.objects.kinds.generatedSqlFor",
  },
});

/**
 * A kind's row on an engine, or undefined.
 * @param {import("../../engines/common.js").EngineId} engine
 * @param {string} kind
 */
export const kindSql = (engine, kind) =>
  Object.hasOwn(KINDS[engine], kind) ? KINDS[engine][kind] : undefined;

/** A kind as the person reads it. */
export const kindLabel = (
  /** @type {import("../../engines/common.js").EngineId} */ engine,
  /** @type {string} */ kind,
) => kindSql(engine, kind)?.label ?? kind;

/** The operations a kind takes on an engine, in the menu's order. */
export function opsOf(
  /** @type {import("../../engines/common.js").EngineId} */ engine,
  /** @type {string} */ kind,
) {
  const ops = kindSql(engine, kind)?.ops ?? [];
  return /** @type {Op[]} */ (
    Object.keys(OPS).filter((op) => ops.includes(/** @type {Op} */ (op)))
  );
}

/** How an object is said: `view public.orders`, `trigger touch on public.people`. */
export function said(
  /** @type {import("../../engines/common.js").EngineId} */ engine,
  /** @type {Target} */ target,
) {
  const label = kindLabel(engine, target.kind);
  if (target.kind === "schema") return `${t("features.objects.kinds.schema")} ${target.name}`;
  const where = engine === "sqlite" && target.schema === "main" ? "" : `${target.schema}.`;
  if (target.table)
    return t("features.objects.kinds.partOn", {
      what: `${label} ${target.name}`,
      table: `${where}${target.table}`,
    });
  return `${label} ${where}${target.name}`;
}

/** Why an operation is not offered for a kind on an engine, or "". */
export function notOffered(
  /** @type {import("../../engines/common.js").EngineId} */ engine,
  /** @type {Op} */ op,
  /** @type {Target} */ target,
) {
  if (opsOf(engine, target.kind).includes(op)) return "";
  const label = kindLabel(engine, target.kind);
  const what = OPS[op].label.replace(/…$/u, "");
  const key =
    op === "source" && target.kind !== "schema"
      ? "features.objects.kinds.isNotOnForADdl"
      : "features.objects.kinds.isNotOnForA";
  return t(key, {
    what: String(what),
    value: String(ENGINE_NAMES[engine]),
    label: String(label),
  });
}

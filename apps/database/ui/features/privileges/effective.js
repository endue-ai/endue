// A role's view (PG-54): what it may do, explained. From roleSql's rows: the roles it inherits from
// and those it may only SET ROLE to, each with its path; every object it may use, each privilege
// with where it comes from (granted to it, to PUBLIC, or to a role it inherits, by which path), and
// what it owns; then what its attributes and PostgreSQL's predefined roles let it do beyond any
// grant. Pure.

import { t } from "../../strings/index.js";

/**
 * @typedef {(string | null)[]} Row
 * @typedef {import("./model.js").Role} Role
 * @typedef {{ role: string, path: string[], inherits: boolean, sets: boolean }} Reach
 * @typedef {{ privilege: string, grantable: boolean, path: string[], grantor: string }} Grant
 * @typedef {{ kind: string, schema: string, name: string, owner: string, owns: string[] | null, grants: Grant[] }} Reached
 * @typedef {{ role: string, reach: Reach[], objects: Reached[], total: number, listed: number, powers: string[] }} RoleView
 */

/** What PostgreSQL's predefined roles let a member do, beyond any grant: the message that says it. */
export const PREDEFINED = /** @type {Record<string, string>} */ ({
  pg_read_all_data: "features.privileges.effective.readAllData",
  pg_write_all_data: "features.privileges.effective.writeAllData",
  pg_read_all_settings: "features.privileges.effective.readAllSettings",
  pg_read_all_stats: "features.privileges.effective.readAllStats",
  pg_stat_scan_tables: "features.privileges.effective.statScanTables",
  pg_monitor: "features.privileges.effective.monitor",
  pg_signal_backend: "features.privileges.effective.signalBackend",
  pg_read_server_files: "features.privileges.effective.readServerFiles",
  pg_write_server_files: "features.privileges.effective.writeServerFiles",
  pg_execute_server_program: "features.privileges.effective.executeServerProgram",
  pg_checkpoint: "features.privileges.effective.checkpoint",
  pg_maintain: "features.privileges.effective.maintain",
  pg_use_reserved_connections: "features.privileges.effective.useReservedConnections",
  pg_create_subscription: "features.privileges.effective.createSubscription",
  pg_database_owner: "features.privileges.effective.databaseOwner",
});

const json = (/** @type {string | null | undefined} */ text) => {
  try {
    const value = JSON.parse(text ?? "[]");
    return Array.isArray(value) ? value.map(String) : [];
  } catch {
    return [];
  }
};
const yes = (/** @type {unknown} */ v) => v === "t" || v === "true";

/** Privileges with where they come from: `SELECT through readers (ana → readers)`. */
function fromWords(/** @type {string[]} */ path, /** @type {string} */ privileges) {
  if (path[0] === "PUBLIC") return t("features.privileges.effective.toPublic", { privileges });
  if (path.length <= 1) return t("features.privileges.effective.directly", { privileges });
  return t("features.privileges.effective.through", {
    privileges,
    role: String(path.at(-1)),
    path: path.join(" → "),
  });
}

/** What a role's attributes let it do. */
export function attributeWords(/** @type {Role | undefined} */ role) {
  if (!role) return [];
  return [
    ...(role.superuser ? [t("features.privileges.effective.isASuperuser")] : []),
    ...(role.login ? [] : [t("features.privileges.effective.cannotLogIn")]),
    ...(role.createDb ? [t("features.privileges.effective.mayCreateDatabases")] : []),
    ...(role.createRole ? [t("features.privileges.effective.mayCreateRoles")] : []),
    ...(role.replication ? [t("features.privileges.effective.mayReplicate")] : []),
    ...(role.bypassRls ? [t("features.privileges.effective.passesRowSecurity")] : []),
    ...(role.inherit ? [] : [t("features.privileges.effective.inheritsNothing")]),
  ];
}

/**
 * The view of a role from its rows.
 * @param {string} role
 * @param {Row[]} rows
 * @returns {RoleView}
 */
export function roleViewOf(role, rows) {
  /** @type {Map<string, Reach>} */
  const reach = new Map();
  /** @type {Map<string, Reached>} */
  const objects = new Map();
  let total = 0;
  for (const r of rows) {
    total = Number(r[9] ?? total);
    const path = json(r[6]);
    if (r[0] === "member") {
      const name = r[3] ?? "";
      const known = reach.get(name);
      const inherits = yes(r[4]);
      const sets = yes(r[5]);
      if (!known || (inherits && !known.inherits) || path.length < known.path.length)
        reach.set(name, {
          role: name,
          path: known?.inherits && !inherits ? known.path : path,
          inherits: inherits || (known?.inherits ?? false),
          sets: sets || (known?.sets ?? false),
        });
      continue;
    }
    const key = `${r[1]}\u0000${r[2]}\u0000${r[3]}`;
    let object = objects.get(key);
    if (!object) {
      object = {
        kind: r[1] ?? "",
        schema: r[2] ?? "",
        name: r[3] ?? "",
        owner: r[8] ?? "",
        owns: null,
        grants: [],
      };
      objects.set(key, object);
    }
    if (r[0] === "owner") object.owns = path;
    else
      object.grants.push({
        privilege: r[4] ?? "",
        grantable: yes(r[5]),
        path,
        grantor: r[7] ?? "",
      });
  }
  const list = [...reach.values()].sort(
    (a, b) => a.path.length - b.path.length || a.role.localeCompare(b.role),
  );
  const powers = list
    .filter((m) => m.inherits && Object.hasOwn(PREDEFINED, m.role))
    .map((m) => t(PREDEFINED[m.role] ?? ""));
  return { role, reach: list, objects: [...objects.values()], total, listed: rows.length, powers };
}

/** That a role owns an object, itself or through a role it is in. */
const ownsWords = (/** @type {string[]} */ path) =>
  path.length <= 1
    ? t("features.privileges.effective.ownsIt")
    : t("features.privileges.effective.ownsItThrough", {
        role: String(path.at(-1)),
        path: path.join(" → "),
      });

/** An object's privileges in one line: `SELECT, INSERT through readers (…); USAGE to PUBLIC`. */
export function grantsLine(/** @type {Reached} */ object) {
  /** @type {Map<string, { path: string[], privileges: Set<string> }>} */
  const by = new Map();
  for (const g of object.grants) {
    const key = fromWords(g.path, "");
    const from = by.get(key) ?? { path: g.path, privileges: new Set() };
    from.privileges.add(
      g.grantable
        ? t("features.privileges.effective.mayGrantIt", { privilege: g.privilege })
        : g.privilege,
    );
    by.set(key, from);
  }
  const parts = [...by.values()].map((f) => fromWords(f.path, [...f.privileges].join(", ")));
  if (object.owns) parts.unshift(ownsWords(object.owns));
  return parts.join("; ");
}

// Connections: what one holds, checked before it is kept; connection URIs read and written
// (postgres://, mysql://, mariadb://, sqlite:); and the list in the app's store. A password is
// never part of a connection: the person types it when the client asks, it stays in memory for the
// session, and a URI's password is handed back separately for that. Whether the desk keeps it in the
// OS keychain is: `keychain: true`, on a PostgreSQL connection only (keychain.js, ADR 0311). A
// PostgreSQL connection may name a client certificate and its key file (`sslcert`, `sslkey`, ADR
// 0331): only the paths are kept, never a key's passphrase. Its session options (search path, role,
// time zone, timeouts, application name, startup script) are engines/pg-options.js's; its password
// command and "through a pooler" are auth/fields.js's (ADR 0354); its SSH tunnel tunnel/fields.js's
// (ADR 0359), without a key, a passphrase or a password.

/**
 * @typedef {import("./engines/common.js").Connection} Connection
 * @typedef {import("./engines/common.js").EngineId} EngineId
 * @typedef {import("./engines/common.js").SslMode} SslMode
 * @typedef {import("./engines/common.js").Tag} Tag
 * @typedef {Pick<import("@endue-ai/app-sdk").AppBridge, "call">} Bridge
 */

import { AUTH, authOf } from "./auth/fields.js";
import { OPTIONS, optionsOf, readOptions, writeOptions } from "./engines/pg-options.js";
import { t } from "./strings/index.js";
import { TUNNEL, tunnelOf } from "./tunnel/fields.js";

export const ENGINE_IDS = /** @type {const} */ (["postgresql", "mysql", "sqlite"]);
export const TAGS = /** @type {const} */ (["none", "development", "staging", "production"]);
/** A connection's colour: one of the theme's category colours, or none. */
export const COLORS = /** @type {const} */ ([
  "",
  "chart-1",
  "chart-2",
  "chart-3",
  "chart-4",
  "chart-5",
  "chart-6",
  "chart-7",
  "chart-8",
]);
export const SSL_MODES = /** @type {const} */ ([
  "default",
  "disable",
  "prefer",
  "require",
  "verify-ca",
  "verify-full",
]);
const STORE_KEY = "connections";
const STORE_LIMIT = 60 * 1024;
const SCHEMES = /** @type {Record<string, EngineId>} */ ({
  postgres: "postgresql",
  postgresql: "postgresql",
  mysql: "mysql",
  mariadb: "mysql",
  sqlite: "sqlite",
  sqlite3: "sqlite",
  file: "sqlite",
});

/** A new connection's fields, for the form. */
export function blank(/** @type {EngineId} */ engine = "postgresql") {
  return /** @type {Connection} */ ({
    id: "",
    name: "",
    engine,
    host: engine === "sqlite" ? "" : "localhost",
    port: null,
    database: "",
    user: "",
    ssl: "default",
    sslCa: "",
    sslCert: "",
    sslKey: "",
    file: "",
    tag: "none",
    readOnly: false,
    group: "",
    color: "",
  });
}

/**
 * A connection checked and tidied, or an Error whose message names the field.
 * @param {Partial<Connection>} raw
 * @param {Connection[]} [others] The other connections, whose names it must not take.
 * @returns {Connection}
 */
export function normalize(raw, others = []) {
  const engine = /** @type {EngineId} */ (raw.engine);
  if (!ENGINE_IDS.includes(engine))
    throw new Error(t("connections.enginePickPostgresqlMysqlMariadbOr"));
  const base = blank(engine);
  // Only the known fields, so nothing else a store or an agent hands in is kept.
  const conn = /** @type {Connection} */ (
    Object.fromEntries(
      Object.entries(base).map(([key, value]) => [
        key,
        raw[/** @type {keyof Connection} */ (key)] ?? value,
      ]),
    )
  );
  conn.engine = engine;
  conn.host = text(t("index.host"), conn.host, 255).trim();
  conn.database = text(t("index.database"), conn.database, 255);
  conn.user = text(t("index.user"), conn.user, 255);
  conn.sslCa = file(t("index.caFile"), conn.sslCa);
  conn.file = text(t("index.file"), conn.file, 1024).trim();
  clientCert(conn);
  if (/\s/u.test(conn.host)) throw new Error(t("connections.hostNoSpaces"));
  if (conn.port !== null && conn.port !== undefined && `${conn.port}` !== "") {
    const port = Number(conn.port);
    if (!Number.isInteger(port) || port < 1 || port > 65535)
      throw new Error(t("connections.portANumberFromTo"));
    conn.port = port;
  } else conn.port = null;
  if (!SSL_MODES.includes(conn.ssl)) throw new Error(t("connections.sslPickOneOfTheModes"));
  if (!TAGS.includes(conn.tag)) throw new Error(t("connections.environmentPickOneOfTheTags"));
  conn.readOnly = conn.readOnly === true;
  // Only when on, so a connection that never chose it reads as before.
  if (/** @type {{ keychain?: unknown }} */ (raw).keychain === true && engine === "postgresql")
    /** @type {{ keychain?: boolean }} */ (conn).keychain = true;
  conn.group = text(t("index.group"), conn.group, 40).trim();
  if (!COLORS.includes(/** @type {never} */ (conn.color)))
    throw new Error(t("connections.colourPickOneOfTheColours"));
  if (engine === "sqlite") {
    if (!conn.file) throw new Error(t("connections.fileTheDatabaseFileLikeData"));
    if (conn.file !== ":memory:") conn.file = path(t("index.file"), conn.file, true);
    conn.host = "";
    conn.port = null;
  }
  conn.name = text(t("index.name"), conn.name, 80).trim() || defaultName(conn);
  Object.assign(conn, optionsOf(/** @type {Record<string, unknown>} */ (raw), conn));
  Object.assign(conn, authOf(/** @type {Record<string, unknown>} */ (raw), conn));
  Object.assign(conn, tunnelOf(/** @type {Record<string, unknown>} */ (raw), conn));
  const taken = others.find(
    (o) => o.id !== conn.id && o.name.toLowerCase() === conn.name.toLowerCase(),
  );
  if (taken) throw new Error(t("connections.nameIsTaken", { name: String(conn.name) }));
  if (!/^[a-z0-9-]{1,40}$/u.test(conn.id)) throw new Error(t("connections.theConnectionHasNoId"));
  return conn;
}

/** The client certificate and key files: PostgreSQL only, full paths, both or neither. */
function clientCert(/** @type {Connection} */ conn) {
  const cert = file(t("index.certificateFile"), conn.sslCert);
  const key = file(t("index.keyFile"), conn.sslKey);
  const postgres = conn.engine === "postgresql";
  if (postgres && cert && !key) throw new Error(t("connections.keyFileTheCertificateFileNeeds"));
  if (postgres && key && !cert) throw new Error(t("connections.certificateFileTheKeyFileNeeds"));
  conn.sslCert = postgres ? cert : "";
  conn.sslKey = postgres ? key : "";
}

/** A field's text: a string without line breaks or NUL, at most `max` characters. */
function text(
  /** @type {string} */ field,
  /** @type {unknown} */ value,
  /** @type {number} */ max,
) {
  if (value === undefined || value === null) return "";
  if (typeof value !== "string")
    throw new Error(t("connections.textExpected", { field: String(field) }));
  if (/[\n\r\0]/u.test(value))
    throw new Error(t("connections.oneLinePlease", { field: String(field) }));
  if (value.length > max)
    throw new Error(t("connections.atMostCharacters", { field: String(field), max: String(max) }));
  return value;
}

/** A path the clients can open: absolute or under ~/. */
function path(
  /** @type {string} */ field,
  /** @type {string} */ value,
  /** @type {boolean} */ required,
) {
  if (!value && !required) return "";
  if (value.startsWith("/") || value.startsWith("~/") || /^[A-Za-z]:[\\/]/u.test(value))
    return value;
  throw new Error(t("connections.aFullPathStartingWithOr", { field: String(field) }));
}

/** A file the person may leave out. */
const file = (/** @type {string} */ field, /** @type {unknown} */ value) =>
  path(field, text(field, value, 1024).trim(), false);

/** user@host/db, or the file's name. */
export function defaultName(/** @type {Connection} */ conn) {
  if (conn.engine === "sqlite") return conn.file.slice(conn.file.lastIndexOf("/") + 1) || conn.file;
  const who = conn.user ? `${conn.user}@` : "";
  return `${who}${conn.host || "localhost"}${conn.database ? `/${conn.database}` : ""}`;
}

/**
 * A connection URI read: the fields it gives, and its password apart.
 * @param {string} uri
 * @returns {{ fields: Partial<Connection>, password?: string }}
 */
export function parseUri(uri) {
  const trimmed = uri.trim();
  const scheme = /^([a-z0-9]+):/iu.exec(trimmed)?.[1]?.toLowerCase() ?? "";
  const engine = SCHEMES[scheme];
  if (!engine) throw new Error(t("connections.aUriStartsWithPostgresMysql"));
  if (engine === "sqlite") {
    let rest = trimmed.slice(scheme.length + 1).replace(/^\/\/(?=\/|~)/u, "");
    rest = decodeURIComponent(rest.split("?")[0] ?? "");
    return { fields: { engine, file: rest } };
  }
  let url;
  try {
    url = new URL(trimmed);
  } catch {
    throw new Error(t("connections.thatUriCannotBeRead"));
  }
  const query = url.searchParams;
  const sslRaw = (
    query.get("sslmode") ??
    query.get("ssl-mode") ??
    query.get("ssl_mode") ??
    ""
  ).toLowerCase();
  const ssl = /** @type {SslMode} */ (
    {
      true: "require",
      required: "require",
      preferred: "prefer",
      disabled: "disable",
      verify_ca: "verify-ca",
      verify_identity: "verify-full",
      false: "disable",
    }[sslRaw] ?? (SSL_MODES.includes(/** @type {SslMode} */ (sslRaw)) ? sslRaw : "default")
  );
  const host = decodeURIComponent(url.hostname).replace(/^\[(.*)\]$/u, "$1");
  /** @type {Partial<Connection>} */
  const fields = {
    engine,
    host: host || (query.get("host") ?? ""),
    port: url.port ? Number(url.port) : null,
    database: decodeURIComponent(url.pathname.replace(/^\//u, "")),
    user: decodeURIComponent(url.username) || (query.get("user") ?? ""),
    ssl,
    sslCa: query.get("sslrootcert") ?? query.get("ssl-ca") ?? "",
  };
  // A client certificate and its key, named only when the URI names them (ADR 0331).
  if (engine === "postgresql" && query.has("sslcert")) fields.sslCert = query.get("sslcert") ?? "";
  if (engine === "postgresql" && query.has("sslkey")) fields.sslKey = query.get("sslkey") ?? "";
  if (engine === "postgresql") Object.assign(fields, readOptions(query));
  const password = url.password ? decodeURIComponent(url.password) : undefined;
  return password === undefined ? { fields } : { fields, password };
}

/** The connection as a URI, without a password. */
export function formatUri(/** @type {Connection} */ conn) {
  if (conn.engine === "sqlite") return `sqlite:${conn.file}`;
  const scheme = conn.engine === "postgresql" ? "postgresql" : "mysql";
  const user = conn.user ? `${encodeURIComponent(conn.user)}@` : "";
  const host = conn.host.includes(":") ? `[${conn.host}]` : encodeURIComponent(conn.host);
  const port = conn.port ? `:${conn.port}` : "";
  const db = conn.database ? `/${encodeURIComponent(conn.database)}` : "";
  const params = new URLSearchParams();
  if (conn.ssl !== "default")
    params.set(conn.engine === "postgresql" ? "sslmode" : "ssl-mode", conn.ssl);
  if (conn.sslCa) params.set(conn.engine === "postgresql" ? "sslrootcert" : "ssl-ca", conn.sslCa);
  if (conn.engine === "postgresql" && conn.sslCert) params.set("sslcert", conn.sslCert);
  if (conn.engine === "postgresql" && conn.sslKey) params.set("sslkey", conn.sslKey);
  writeOptions(conn, params);
  const query = params.size ? `?${params}` : "";
  return `${scheme}://${user}${host}${port}${db}${query}`;
}

/** A new id: `c-` and ten characters. */
export function newId(/** @type {() => number} */ random = Math.random) {
  let out = "";
  while (out.length < 10) out += Math.floor(random() * 36).toString(36);
  return `c-${out}`;
}

/**
 * The kept connections; entries that no longer pass the checks are left out.
 * @param {Bridge} bridge
 * @returns {Promise<Connection[]>}
 */
export async function loadConnections(bridge) {
  const kept = await bridge.call("store.get", { key: STORE_KEY }).catch(() => ({}));
  const list = Array.isArray(kept.value) ? kept.value : [];
  /** @type {Connection[]} */
  const out = [];
  for (const raw of list) {
    try {
      out.push(normalize(/** @type {Partial<Connection>} */ (raw), out));
    } catch {
      // A hand-edited or older entry that does not pass stays out of the list.
    }
  }
  return out;
}

/** Keep the list; it must fit the store's 64 KiB per value. */
export async function saveConnections(
  /** @type {Bridge} */ bridge,
  /** @type {Connection[]} */ list,
) {
  if (JSON.stringify(list).length > STORE_LIMIT)
    throw new Error(t("connections.tooManyConnectionsToKeepRemove"));
  await bridge.call("store.set", { key: STORE_KEY, value: list });
}

/** The fields a session signs in with: a change to any closes the connection's sessions. */
export const SIGN_IN = /** @type {const} */ ([
  "engine",
  "host",
  "port",
  "database",
  "user",
  "ssl",
  "sslCa",
  "sslCert",
  "sslKey",
  "readOnly",
  ...OPTIONS,
  ...AUTH,
  ...TUNNEL,
]);

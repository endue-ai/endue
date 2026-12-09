import { t } from "../strings/index.js";
// What every engine shares: the shapes a run plans and returns, and the steps of turning a client's
// outcome into statement outcomes (rows kept up to the limit, the first statement without its
// marker as the one that failed or was stopped, those after it as not run).

/**
 * @typedef {import("../sql/lexer.js").Dialect} Dialect
 * @typedef {import("../sql/split.js").Statement} Statement
 * @typedef {"postgresql" | "mysql" | "sqlite"} EngineId
 * @typedef {"none" | "development" | "staging" | "production"} Tag
 * @typedef {"default" | "disable" | "prefer" | "require" | "verify-ca" | "verify-full"} SslMode
 * @typedef {{
 *   id: string, name: string, engine: EngineId, host: string, port: number | null,
 *   database: string, user: string, ssl: SslMode, sslCa: string, file: string,
 *   tag: Tag, readOnly: boolean, group?: string, color?: string, sslCert?: string, sslKey?: string,
 *   searchPath?: string, role?: string, timeZone?: string, lockTimeout?: string,
 *   idleTimeout?: string, applicationName?: string, startup?: string,
 *   passwordCommand?: string, pooler?: boolean,
 *   sshHost?: string, sshPort?: number, sshUser?: string, sshAuth?: "key" | "agent" | "password",
 *   sshKey?: string, sshJump?: string,
 * }} Connection
 *   `sslCert` and `sslKey`: the client certificate and key files a PostgreSQL connection presents
 *   (ADR 0331); paths only. `searchPath` to `startup`: a PostgreSQL connection's session options,
 *   each only when set (pg-options.js). `passwordCommand` and `pooler`: PG-14's (auth/fields.js).
 *   `sshHost` to `sshJump`: its SSH tunnel, kept only when it has one (tunnel/fields.js, ADR 0359).
 * @typedef {{ columns: string[], rows: (string | null)[][], truncated: boolean, types?: number[], origins?: { table: number, column: number }[], window?: Window }} ResultSet
 *   `types`: each column's type OID, on PostgreSQL (a session's RowDescription); `origins` each
 *   column's table OID and column number there (0 and 0 for an expression; ctid is column -1);
 *   `window` the rows held of a read its cursor still holds (PG-22, engines/pg-cursor.js).
 * @typedef {{
 *   id: string, first: number, known: number, done: boolean, page: number,
 *   base?: string, sort?: import("../grid/filters.js").SortKey[], filters?: import("../grid/filters.js").Filter[],
 *   gone?: string, widths?: { ch: number, px: number[] },
 * }} Window
 *   `first` is the row number of the first row held; `known` the rows the server gave so far (all of
 *   them when `done`); `base` the statement before the grid's ORDER BY or WHERE went around it; `gone`
 *   why the rest cannot be read.
 * @typedef {"sql" | "auth" | "connect" | "client" | "timeout" | "cancelled" | "missing" | "refused"} ErrorKind
 * @typedef {{ kind: ErrorKind, message: string, code?: string, detail?: string, position?: number, gone?: true }} DbError
 *   `position` is an offset in the statement's text; `gone`: the session's call failed, so whether
 *   the statement ran is not known.
 * @typedef {{
 *   index: number, ran: boolean, sets: ResultSet[], affected: number | null,
 *   warnings: number, notices: string[], error?: DbError,
 * }} StatementOutcome
 * @typedef {{ statements: StatementOutcome[], notices: string[], error?: DbError, ms: number }} RunResult
 *   `error` is the run's own failure (cannot connect, no client), when no statement holds it.
 * @typedef {{ feed(chunk: string): number }} Counter
 * @typedef {{
 *   command: string, args: string[], env: Record<string, string>, cwd?: string,
 *   nonce: string, statements: Statement[], maxRows: number,
 *   counter?: Counter, stopAfter: number, reason?: string,
 * }} Invocation
 *   `stopAfter` > 0 stops the client once the counter reaches it (a single read, enough rows);
 *   `reason` is what the desk's ask for the program says, when not the client's words.
 * @typedef {{
 *   code: number | null, signal: string | null, stdout: string, stderr: string,
 *   stopped: boolean, cancelled: boolean, timedOut: boolean, overflow: boolean, ms: number,
 * }} Outcome
 * @typedef {{
 *   statements: Statement[], maxRows: number, timeoutMs: number, password?: string,
 *   mode: "run" | "transaction" | "dry-run", flavor?: "mysql" | "mariadb", nonce: string,
 *   single: boolean,
 * }} PlanOptions
 *   `single`: one statement that returns rows, which may be stopped once it has enough.
 */

/** The run as a whole failed: every statement is not run, and `error` says why. */
export function failedRun(
  /** @type {Statement[]} */ statements,
  /** @type {DbError} */ error,
  ms = 0,
) {
  return { statements: statements.map((_, index) => notRun(index)), notices: [], error, ms };
}

/** @returns {StatementOutcome} */
export function notRun(/** @type {number} */ index) {
  return { index, ran: false, sets: [], affected: null, warnings: 0, notices: [] };
}

/**
 * A table as a result set: at most `maxRows` rows, `truncated` when more arrived or the client was
 * stopped while it still had rows.
 * @param {string[]} columns
 * @param {(string | null)[][]} rows
 * @param {number} maxRows
 * @param {boolean} [stopped]
 * @returns {ResultSet}
 */
export function resultSet(columns, rows, maxRows, stopped = false) {
  return {
    columns,
    rows: rows.length > maxRows ? rows.slice(0, maxRows) : rows,
    truncated: rows.length > maxRows || (stopped && rows.length >= maxRows),
  };
}

/** Why the client ended without finishing, when it was not a failure of the statement. */
export function endedBy(/** @type {Outcome} */ outcome, /** @type {number} */ timeoutMs) {
  if (outcome.cancelled)
    return /** @type {DbError} */ ({ kind: "cancelled", message: t("engines.common.cancelled") });
  if (outcome.timedOut)
    return /** @type {DbError} */ ({
      kind: "timeout",
      message: t("engines.common.stoppedAfterSTheStatementTimeout", {
        value: String(Math.round(timeoutMs / 1000)),
      }),
    });
  if (outcome.overflow)
    return /** @type {DbError} */ ({
      kind: "client",
      message: t("engines.common.theClientWroteMoreThanMib"),
    });
  return undefined;
}

/** Lines that are not empty, trimmed at the end. */
export const linesOf = (/** @type {string} */ text) =>
  text
    .split("\n")
    .map((line) => line.trimEnd())
    .filter((line) => line !== "");

/** Whether a client's words say a password is missing or wrong. */
export function authFailed(/** @type {string} */ text) {
  return /Access denied for user|ERROR 1045|ERROR 1698/iu.test(text);
}

/** The environment's PATH-free part, without empty values. */
export function env(/** @type {Record<string, string | undefined | null | false>} */ values) {
  /** @type {Record<string, string>} */
  const out = {};
  for (const [key, value] of Object.entries(values)) if (value) out[key] = value;
  return out;
}

/** The position of `line`/`column` (1-based) of a statement's text, as an offset. */
export function offsetIn(
  /** @type {string} */ text,
  /** @type {number} */ line,
  /** @type {number} */ column,
) {
  let offset = 0;
  for (let l = 1; l < line; l++) {
    const nl = text.indexOf("\n", offset);
    if (nl < 0) return undefined;
    offset = nl + 1;
  }
  return Math.min(text.length, offset + Math.max(0, column - 1));
}

// What a proposal is before the person takes it (PG-90): the marks of its statements, by the same
// classification the guards use (a write, a schema change, what is dangerous, what no client may
// run here, what a read-only or production connection does with it), and the server's check.
// The server is asked to plan each statement with EXPLAIN (EXPLAIN QUERY PLAN on SQLite), which
// never runs it, as the app's own read; a statement EXPLAIN does not take, or one with
// parameters, is offered as not checked, and so is everything after it. A proposal taken into the
// console runs only when the person runs it, under every guard a typed statement passes.

import { engineOf } from "../../engines/index.js";
import { classify } from "../../sql/classify.js";
import { split } from "../../sql/split.js";
import { t as messageText } from "../../strings/index.js";

/**
 * @typedef {import("../../engines/common.js").Connection} Connection
 * @typedef {{ state: "ok" | "refused" | "unchecked", text: string }} ServerCheck
 * @typedef {{ write: boolean, marks: string[] }} Marks
 */

/** The verbs EXPLAIN plans without running. */
const EXPLAINED = new Set([
  "SELECT",
  "WITH",
  "VALUES",
  "TABLE",
  "INSERT",
  "UPDATE",
  "DELETE",
  "MERGE",
]);
const KINDS = /** @type {Record<string, string>} */ ({
  write: "features.assist.check.writes",
  ddl: "features.assist.check.changesTheSchema",
  transaction: "features.assist.check.controlsATransaction",
  session: "features.assist.check.changesTheSession",
});

/**
 * The marks of a proposal's text on a connection.
 * @param {Pick<Connection, "engine" | "readOnly" | "tag">} conn
 * @param {string} text
 * @returns {Marks}
 */
export function marksOf(conn, text) {
  const { dialect } = engineOf(conn.engine);
  /** @type {string[]} */
  const marks = [];
  let write = false;
  for (const statement of split(text, dialect)) {
    const c = classify(statement, dialect);
    if (c.refused) marks.push(c.refused);
    if (c.kind === "read") continue;
    if (c.kind === "write" || c.kind === "ddl") write = true;
    marks.push(messageText(KINDS[c.kind] ?? "features.assist.check.writes", { verb: c.verb }));
    if (c.dangerous) marks.push(c.dangerous);
  }
  if (write && conn.readOnly)
    marks.push(messageText("features.assist.check.thisConnectionIsReadOnlyA"));
  else if (write && conn.tag === "production")
    marks.push(messageText("features.assist.check.thisConnectionIsTaggedProductionA"));
  return { write, marks: [...new Set(marks)] };
}

/** How the server is asked to plan a statement. */
const explainOf = (/** @type {string} */ dialect) =>
  dialect === "sqlite" ? "EXPLAIN QUERY PLAN" : "EXPLAIN";

/**
 * Ask the server to plan each statement of a proposal, in order, without running any.
 * @param {import("../../feature-host.js").Deps} deps
 * @param {Connection} conn
 * @param {string} text
 * @returns {Promise<ServerCheck>}
 */
export async function checkWithServer(deps, conn, text) {
  const { dialect } = engineOf(conn.engine);
  const statements = split(text, dialect);
  if (!statements.length)
    return { state: "unchecked", text: messageText("features.assist.check.nothingToCheck") };
  let checked = 0;
  for (const statement of statements) {
    const c = classify(statement, dialect);
    const why = c.refused
      ? c.refused
      : !EXPLAINED.has(c.verb)
        ? messageText("features.assist.check.theServerPlansOnlyReadsAnd", { verb: String(c.verb) })
        : statement.tokens.some((t) => t.type === "param")
          ? messageText("features.assist.check.itHasParameters")
          : "";
    if (why) {
      return {
        state: "unchecked",
        text: checked
          ? messageText("features.assist.check.notCheckedPastTheFirst", { count: checked, why })
          : messageText("features.assist.check.notCheckedByTheServer", { why }),
      };
    }
    try {
      const done = await deps.execute(conn, `${explainOf(dialect)} ${statement.text}`, {
        catalog: true,
        interactive: false,
        maxRows: 1,
      });
      const error = done.result.error ?? done.result.statements[0]?.error;
      if (error)
        return {
          state: "refused",
          text: messageText("features.assist.check.theServerRefusesIt", { why: error.message }),
        };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      return {
        state: "unchecked",
        text: messageText("features.assist.check.notCheckedError", { why: message }),
      };
    }
    checked++;
  }
  return {
    state: "ok",
    text: messageText("features.assist.check.checkedByTheServerItPlans", {
      value: String(explainOf(dialect)),
    }),
  };
}

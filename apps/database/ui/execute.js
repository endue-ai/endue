// Running SQL on a connection: cut it into statements, check them (what no client may run here,
// writes on a read-only connection, a dry run that could not roll back, session state through a
// pooler), ask the person before what is hard to undo, then run them (a COPY through standard input
// or output with its file, copy/, PG-23): PostgreSQL on a session of the core's
// (engines/pg-session.js, ADR 0281), the other engines by their client, whose output the result
// worker reads (#38). When the server or the client says a password is missing or wrong, ask for one
// once and run again. The "describe" mode runs nothing: PostgreSQL says what each statement takes
// and returns (ADR 0353), asking no one and on any connection, a read-only one too. No DOM.

import { pooledRefusal } from "./auth/pooler.js";
import { COPY_UNCHECKED, copyStep } from "./copy/plan.js";
import { failedRun } from "./engines/common.js";
import { engineOf } from "./engines/index.js";
import { nonce as makeNonce } from "./engines/text.js";
import { classify, readsOnly } from "./sql/classify.js";
import { split } from "./sql/split.js";
import { t } from "./strings/index.js";

/**
 * @typedef {import("./engines/common.js").Connection} Connection
 * @typedef {import("./engines/common.js").RunResult} RunResult
 * @typedef {import("./engines/common.js").DbError} DbError
 * @typedef {import("./sql/split.js").Statement} Statement
 * @typedef {import("./sql/classify.js").Class} Class
 * @typedef {import("./settings.js").Settings} Settings
 * @typedef {"run" | "transaction" | "dry-run" | "describe"} Mode
 *   `describe` runs nothing: PostgreSQL answers what each statement takes and returns (ADR 0353).
 * @typedef {{ conn: Connection, sql: string, statements: Statement[], classes: Class[], mode: Mode, result: RunResult, at: number }} Execution
 * @typedef {{ mode?: Mode, maxRows?: number, interactive?: boolean, agent?: boolean, catalog?: boolean, asked?: boolean, statements?: Statement[], session?: import("./session/keeper.js").Owner, signal?: AbortSignal, shown?: string[], background?: boolean, permissionsReviewed?: boolean, copy?: import("./copy/stream.js").Copy, shared?: import("./engines/pg-script.js").Shared }} ExecuteOptions
 *   `interactive: false` never asks for a password; `agent` asks before any write; `catalog` is the
 *   app's own reading and asks nothing; `asked` says the caller put its own question to the person
 *   (the guards still refuse); `session` runs PostgreSQL on the session that console or table view
 *   keeps (PG-02, ADR 0320), else on a short one of the run's own; `signal` cancels this run alone,
 *   as Cancel does every run; `shown` is what a question shows of the statements instead of their
 *   text (a role's password masked); `background` is a read the app starts on its own (a
 *   panel's period), refused on a connection the person disconnected (ADR 0339);
 *   `permissionsReviewed` keeps a form's Test from asking again after its review; `copy` is where a
 *   COPY ... TO STDOUT writes or a COPY ... FROM STDIN reads (copy/index.js), else `copies` asks;
 *   `shared` runs on the short session of the runs given the same object, which its maker closes.
 * @typedef {{
 *   runner: { run(invocation: import("./engines/common.js").Invocation, options?: { timeoutMs?: number, signal?: AbortSignal, quiet?: boolean }): Promise<import("./engines/common.js").Outcome> },
 *   output: Pick<import("./output-client.js").OutputReader, "read">,
 *   clients: { get(engine: import("./engines/common.js").EngineId): Promise<import("./clients.js").Client> },
 *   sessions?: Pick<ReturnType<typeof import("./engines/pg-session.js").createSessions>, "run">,
 *   settings(): Settings,
 *   confirm(title: string, reasons: string[], act?: string): Promise<boolean>,
 *   passwords: { get(id: string): string | undefined, set(id: string, value: string): void, ask(conn: Connection, why: string): Promise<string | undefined> },
 *   cancelled(message: string): Error,
 *   copies?: { ask(conn: Connection, statement: Statement, direction: "in" | "out"): Promise<import("./copy/stream.js").Copy | undefined> },
 *   now?(): number,
 *   random?(): number,
 * }} Deps
 */

/** A run refused before it started; its message is the sentence to show. */
export class Refusal extends Error {
  constructor(/** @type {string} */ message) {
    super(message);
    this.name = "Refusal";
  }
}

/** @param {Deps} deps */
export function createExecutor(deps) {
  const now = deps.now ?? (() => Date.now());

  /**
   * @param {Connection} conn
   * @param {string} sql
   * @param {ExecuteOptions} [options]
   * @returns {Promise<Execution>}
   */
  const execute = async (conn, sql, options = {}) => {
    const engine = engineOf(conn.engine);
    const mode = options.mode ?? "run";
    const statements = options.statements ?? split(sql, engine.dialect);
    if (statements.length === 0) throw new Refusal(t("execute.nothingToRunTheEditorHolds"));
    const classes = statements.map((statement) => classify(statement, engine.dialect));
    const describe = mode === "describe";
    if (describe && !("session" in engine))
      throw new Refusal(t("execute.onlyPostgresqlChecksAStatementWithout"));
    const step = copyStep(engine.dialect, statements, options);
    if (typeof step === "string") throw new Refusal(step);
    // A check streams nothing, so a COPY's is refused before any file is asked for (copy/plan.js).
    if (step && describe) throw new Refusal(COPY_UNCHECKED());
    // The COPY this run streams is let through; every other guard holds.
    check(
      conn,
      engine.ddlCommits,
      step ? classes.map((c) => ({ ...c, refused: "" })) : classes,
      mode,
    );
    const pooledWhy = pooledRefusal(conn, statements); // through a pooler (ADR 0354)
    if (pooledWhy) throw new Refusal(pooledWhy);
    if (!options.catalog && !options.asked && !describe)
      await confirm(conn, statements, classes, mode, options.agent === true, options.shown);
    const copy =
      step && (options.copy ?? (await deps.copies?.ask(conn, step.statement, step.direction)));
    if (step && !copy) throw deps.cancelled(t("execute.notCopied"));
    // An agent's read, which nobody was asked about, runs in the engine's own read-only session:
    // a statement that reads as a read but would change something is refused by the engine.
    const session =
      options.agent === true && readsOnly(classes) ? { ...conn, readOnly: true } : conn;
    const settings = deps.settings();
    const maxRows = options.maxRows ?? settings.maxRows;
    const timeoutMs = settings.timeoutSeconds * 1000;
    const single = statements.length === 1 && (classes[0]?.rows ?? false) && mode === "run";
    const at = now();

    const attempt = async (/** @type {string | undefined} */ password) => {
      if (options.signal?.aborted)
        return failedRun(statements, { kind: "cancelled", message: t("execute.cancelled") });
      const signal = options.signal ? { signal: options.signal } : {};
      if ("session" in engine) {
        if (!deps.sessions)
          return failedRun(statements, {
            kind: "client",
            message: t("execute.noDatabaseSessionsHere"),
          });
        const typed = password !== undefined ? { password } : {};
        // A check on a session of its own opens it read-only: nothing it does can write.
        const on = describe && !options.session ? { ...conn, readOnly: true } : conn;
        return deps.sessions.run(on, {
          statements,
          maxRows,
          timeoutMs,
          mode,
          ...typed,
          ...(options.session ? { session: options.session } : {}),
          ...(options.agent ? { agent: true } : {}),
          ...signal,
          ...(options.interactive === false ? { quiet: true } : {}),
          ...(options.permissionsReviewed ? { permissionsReviewed: true } : {}),
          ...(options.background ? { background: true } : {}),
          ...(copy ? { copy } : {}),
          ...(options.shared ? { shared: options.shared } : {}),
        });
      }
      try {
        const client = await deps.clients.get(conn.engine);
        const invocation = engine.plan(session, {
          statements,
          maxRows,
          timeoutMs,
          ...(password !== undefined ? { password } : {}),
          mode,
          flavor: client.flavor === "mariadb" ? "mariadb" : "mysql",
          nonce: makeNonce(deps.random),
          single,
        });
        invocation.command = client.command;
        const outcome = await deps.runner.run(invocation, {
          timeoutMs,
          ...signal,
          quiet: options.agent === true || options.permissionsReviewed === true,
        });
        // Read in the result worker: what the client printed is never parsed on this thread (#38).
        const result = await deps.output.read(engine.id, outcome, invocation, timeoutMs);
        if (outcome.cancelled && !result.statements.some((s) => s.error?.kind === "cancelled"))
          result.notices.push(t("execute.cancelledTheStatementsShownHadFinished"));
        return result;
      } catch (error) {
        if (/** @type {{ name?: string }} */ (error)?.name === "AbortError")
          return failedRun(statements, { kind: "cancelled", message: t("execute.cancelled") });
        const kind =
          /** @type {{ kind?: string }} */ (error)?.kind === "missing" ? "missing" : "client";
        const message = error instanceof Error ? error.message : String(error);
        return failedRun(statements, { kind, message });
      }
    };

    let result = await attempt(deps.passwords.get(conn.id));
    const auth = authError(result);
    if (auth && options.interactive !== false) {
      const typed = await deps.passwords.ask(conn, auth.message);
      if (typed !== undefined) {
        result = await attempt(typed);
        if (!authError(result)) deps.passwords.set(conn.id, typed);
      }
    }
    return { conn, sql, statements, classes, mode, result, at };
  };

  /**
   * Ask before writes on a production connection, before dangerous statements anywhere (both under
   * the `confirm` setting), and before any write an agent asks for (always).
   * @param {Connection} conn
   * @param {Statement[]} statements
   * @param {Class[]} classes
   * @param {Mode} mode
   * @param {boolean} agent
   * @param {string[]} [shown] What to show of the statements instead of their text.
   */
  const confirm = async (conn, statements, classes, mode, agent, shown) => {
    if (mode === "dry-run") return;
    const writes = classes.some((c) => c.kind === "write" || c.kind === "ddl" || c.opensWrite);
    const dangerous = classes.flatMap((c, i) =>
      c.dangerous
        ? [t("features.audit.run.statement", { n: String(i + 1), why: c.dangerous })]
        : [],
    );
    const production = conn.tag === "production" && writes;
    const asked = deps.settings().confirm && (production || dangerous.length > 0);
    if (!asked && !(agent && writes)) return;
    const reasons = [
      ...(agent && writes ? [t("execute.anAgentAsksToChangeData")] : []),
      ...(production ? [t("execute.isTaggedProduction", { name: String(conn.name) })] : []),
      ...dangerous,
      ...(shown ?? statements.map((s) => s.text)).slice(0, 3).map(oneLine),
      ...(statements.length > 3
        ? [t("features.audit.run.andMoreStatements", { count: statements.length - 3 })]
        : []),
    ];
    if (
      !(await deps.confirm(
        statements.length === 1
          ? t("features.audit.run.runThisOn", { name: conn.name })
          : t("features.audit.run.runStatementsOn", { count: statements.length, name: conn.name }),
        reasons,
        t("ask.run"),
      ))
    )
      throw deps.cancelled(t("execute.notRun"));
  };

  return { execute };
}

/**
 * What no run may do (a check, which executes nothing, only the first): a statement a client must
 * not see, a write on a read-only connection, a dry
 * run holding its own transaction (or DDL that commits at once), a transaction run holding its own.
 * @param {Connection} conn
 * @param {boolean} ddlCommits
 * @param {Class[]} classes
 * @param {Mode} mode
 */
export function check(conn, ddlCommits, classes, mode) {
  const at = (/** @type {(c: Class) => unknown} */ test) => classes.findIndex(test);
  const refused = at((c) => c.refused !== "");
  if (refused >= 0) {
    const why = classes[refused]?.refused;
    throw new Refusal(t("features.audit.run.statement", { n: String(refused + 1), why }));
  }
  // A check executes nothing, so a read-only connection checks a write as well as a read.
  if (mode === "describe") return;
  if (conn.readOnly && !readsOnly(classes)) {
    const index = at((c) => c.kind === "write" || c.kind === "ddl" || c.opensWrite);
    const verb = classes[index]?.verb ?? "it";
    throw new Refusal(
      t("execute.isReadOnlyStatementMayChange", {
        name: String(conn.name),
        value: String(index + 1),
        verb: String(verb),
      }),
    );
  }
  const own = at((c) => c.kind === "transaction");
  if (mode !== "run" && own >= 0) {
    throw new Refusal(
      mode === "dry-run" ? t("execute.aDryRunRollsBackAt") : t("execute.runInATransactionHoldsIts"),
    );
  }
  if (mode === "dry-run" && ddlCommits && at((c) => c.kind === "ddl") >= 0)
    throw new Refusal(t("execute.mysqlCommitsDdlAtOnceSo"));
}

/** The authentication failure a run ended with, if any. */
export function authError(/** @type {RunResult} */ result) {
  if (result.error?.kind === "auth") return result.error;
  return result.statements.find((s) => s.error?.kind === "auth")?.error;
}

/** A statement on one line, cut at 120 characters. */
export function oneLine(/** @type {string} */ text) {
  const line = text.replace(/\s+/gu, " ").trim();
  return line.length > 120 ? `${line.slice(0, 119)}…` : line;
}

// Cancel a session's statement (pg_cancel_backend) or end the session (pg_terminate_backend). The
// classifier reads both as writes (ADR 0328); this module asks its own question with the session's
// statement, so deps.execute is told it was asked. A read-only connection refuses, a session that
// runs no statement has nothing to cancel, and every cancel and end is asked first, whoever asks
// (the panel, the palette, an agent), with a production connection named first and the session's
// statement shown. A refusal of the server (a role without pg_signal_backend) is said in its own
// words. No DOM.

import { oneLine } from "../../execute.js";
import { t } from "../../strings/index.js";
import { durationOf } from "./model.js";
import { wordsOf } from "./read.js";
import { signalSql } from "./sql.js";

/**
 * @typedef {import("../../engines/common.js").Connection} Connection
 * @typedef {import("./model.js").Session} Session
 * @typedef {"cancel" | "end"} How
 */

/** Why a connection's sessions are not signalled from here, or "". */
export const refusal = (/** @type {Pick<Connection, "name" | "readOnly">} */ conn) =>
  conn.readOnly
    ? t("features.activity.signal.isReadOnlyItsSessionsAre", { name: String(conn.name) })
    : "";

/** Why a session has no statement to cancel, or "" (a hidden state may have one). */
export function nothingToCancel(/** @type {Session} */ s) {
  if (s.state === null || s.state === "active" || s.state === "fastpath function call") return "";
  return t(
    s.state.startsWith("idle in transaction")
      ? "features.activity.signal.sessionRunsNoStatementInATransaction"
      : "features.activity.signal.sessionRunsNoStatementNowThere",
    { pid: String(s.pid), state: s.state },
  );
}

/** Whose a session is and where: "alice on shop". */
export const roleOn = (/** @type {Session} */ s) =>
  t("features.activity.signal.roleOnDatabase", {
    role: s.user ?? t("features.activity.signal.anotherRole"),
    database: s.database ?? t("features.activity.signal.noDatabase"),
  });

/**
 * The question asked first: what will happen to which session, production first.
 * @param {How} how
 * @param {Pick<Connection, "name" | "tag">} conn
 * @param {Session} s
 */
export function questionOf(how, conn, s) {
  const title =
    how === "cancel"
      ? t("features.activity.signal.cancelTheStatementOfSessionOn", {
          pid: String(s.pid),
          name: String(conn.name),
        })
      : t("features.activity.signal.endSessionOn", { pid: String(s.pid), name: String(conn.name) });
  const statement = s.hidden
    ? t("features.activity.signal.itsStatementIsHidden")
    : s.query
      ? t("features.activity.signal.statement", { sql: oneLine(s.query) })
      : t("features.activity.signal.itHasRunNoStatement");
  const state = s.state
    ? s.stateMs === null
      ? s.state
      : t("features.activity.signal.stateFor", { state: s.state, time: durationOf(s.stateMs) })
    : t("features.activity.signal.stateHidden");
  const where = [
    roleOn(s),
    s.application || t("features.activity.signal.noApplicationName"),
    state,
  ].join(" · ");
  const effect =
    how === "cancel"
      ? t("features.activity.signal.theStatementStopsWithAnError")
      : t("features.activity.signal.itsConnectionClosesAndItsOpen");
  const production =
    conn.tag === "production"
      ? [t("features.activity.signal.isTaggedProduction", { name: String(conn.name) })]
      : [];
  return { title, reasons: [...production, statement, where, effect] };
}

/**
 * Ask, then signal; resolves with the sentence to say.
 * @param {Pick<import("../../feature-host.js").Deps, "confirm" | "execute" | "cancelled">} deps
 * @param {How} how
 * @param {Connection} conn
 * @param {Session} s
 * @param {number} version server_version_num
 */
export async function stop(deps, how, conn, s, version, approved = false) {
  const refused = refusal(conn) || (how === "cancel" ? nothingToCancel(s) : "");
  if (refused) throw new Error(refused);
  const { title, reasons } = questionOf(how, conn, s);
  if (
    !(
      approved ||
      (await deps.confirm(
        title,
        reasons,
        t(how === "cancel" ? "ask.cancelStatement" : "ask.endSession"),
      ))
    )
  )
    throw deps.cancelled(
      how === "cancel"
        ? t("features.activity.signal.notCancelled")
        : t("features.activity.signal.notEnded"),
    );
  const { result } = await deps.execute(conn, signalSql(how, s.pid, version), { asked: true });
  const outcome = result.statements[0];
  /** @param {string} why */
  const not = (why) =>
    t(
      how === "cancel"
        ? "features.activity.signal.notCancelledWhy"
        : "features.activity.signal.notEndedWhy",
      { why },
    );
  const error = result.error ?? outcome?.error;
  if (error) throw new Error(not(wordsOf(error)));
  if (outcome?.sets[0]?.rows[0]?.[0] !== "t") {
    const notice = [...(outcome?.notices ?? []), ...result.notices][0];
    const why = notice
      ? notice.replace(/^[A-Z]+:\s*/u, "")
      : t("features.activity.signal.sessionIsGone", { pid: String(s.pid) });
    throw new Error(not(`${why}.`));
  }
  return how === "cancel"
    ? t("features.activity.signal.cancelledTheStatementOfSession", { pid: String(s.pid) })
    : t("features.activity.signal.endedSession", { pid: String(s.pid) });
}

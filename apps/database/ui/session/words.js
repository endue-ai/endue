import { t } from "../strings/index.js";
// The words of a kept PostgreSQL session (PG-02, ADR 0320): its state in the header (not connected,
// idle, running, in a transaction, in a failed transaction, lost) with the sentence under it, why a
// session ended (db.closed's reason, the idle timer, a failure in the run), what the first run on a
// new session says when the last one ended without the person, and the reasons a close asks about
// while a transaction is open. Pure.

/**
 * @typedef {import("@endue-ai/bridge").DbTransaction} Transaction
 * @typedef {"none" | "idle" | "running" | "open" | "failed" | "lost"} State
 * @typedef {{ state: State, label: string, tone: string, detail: string, pid?: number }} SessionModel
 *   What the header draws: `tone` is the status dot's (`data-tone`), `detail` its title.
 * @typedef {{ why: string, transaction: Transaction, lost: boolean, reason?: string }} Gone
 *   How the last session of an owner ended without the person: lost, or closed while idle;
 *   `reason` is db.closed's, "run" for one a run found gone, "slept" for one the wake check found.
 */

/** @type {Record<State, string>} */
export const LABELS = {
  get none() {
    return t("session.words.notConnected");
  },
  get idle() {
    return t("session.words.idle");
  },
  get running() {
    return t("session.words.running");
  },
  get open() {
    return t("session.words.inATransaction");
  },
  get failed() {
    return t("session.words.inAFailedTransaction");
  },
  get lost() {
    return t("session.words.sessionLost");
  },
};

/** @type {Record<State, string>} */
const TONES = {
  none: "",
  idle: "success",
  running: "info",
  open: "warning",
  failed: "danger",
  lost: "danger",
};

/** What a failed transaction refuses, and what a run inside one is told. */
export const FAILED = () => t("session.words.aStatementFailedInTheTransaction");
export const ROLLBACK_FIRST = () => t("session.words.theTransactionFailedRunRollbackFirst");

/** The rolled-back sentence for a transaction that was open when its session ended. */
const rolledBack = (/** @type {Transaction} */ transaction) =>
  transaction === "idle" ? "" : t("session.words.itsOpenTransactionWasRolledBack");

/**
 * What the header shows for an owner: its session's state, else how the last one ended.
 * @param {{ running: boolean, transaction: Transaction, pid: number } | undefined} entry
 * @param {Gone | undefined} gone
 * @returns {SessionModel}
 */
export function modelOf(entry, gone) {
  /** @type {State} */
  const state = entry
    ? entry.running
      ? "running"
      : entry.transaction === "open"
        ? "open"
        : entry.transaction === "failed"
          ? "failed"
          : "idle"
    : gone?.lost
      ? "lost"
      : "none";
  const at = entry ? t("session.words.session", { pid: String(entry.pid) }) : "";
  const detail = {
    none: gone
      ? t("session.words.theNextRunOpensANew", { why: String(gone.why) })
      : t("session.words.noSessionYetTheFirstRun"),
    idle: t("session.words.isIdleItsLastUntilThe", { at: String(at) }),
    running: t("session.words.runsAStatement", { at: String(at) }),
    open: t("session.words.isInATransactionCommitOr", { at: String(at) }),
    failed: `${at}: ${FAILED()}`,
    lost: t("session.words.theNextRunOpensANew2", {
      value: String(gone?.why ?? t("session.words.theSessionEnded")),
      value2: String(rolledBack(gone?.transaction ?? "idle")),
    }),
  }[state];
  return {
    state,
    label: LABELS[state],
    tone: TONES[state],
    detail,
    ...(entry ? { pid: entry.pid } : {}),
  };
}

/**
 * Why the core ended a session, from db.closed.
 * @param {import("@endue-ai/bridge").DbClosedData} data
 */
export function closedWhy(data) {
  const said = data.error?.message ?? data.message;
  const with_ = (/** @type {string} */ text) => (said ? `${text}: ${said}` : text);
  if (data.reason === "server") return with_(t("session.words.theServerEndedTheSession"));
  if (data.reason === "io") return with_(t("session.words.theNetworkToTheServerFailed"));
  if (data.reason === "encoding") return t("session.words.theServerSClientEncodingStopped");
  if (data.reason === "revoked") return t("session.words.theGrantToConnectToThis");
  if (data.reason === "desk") return t("session.words.theDeskLetTheSessionGo");
  if (data.reason === "unloaded") return t("session.words.theAppStopped");
  return t("session.words.theSessionWasClosedAStatement");
}

/** Why the idle timer closed a session. */
export const idleWhy = (/** @type {number} */ ms) => {
  const minutes = Math.round(ms / 60_000);
  return t("session.words.closedAfterMinuteIdle", { count: minutes });
};

const lower = (/** @type {string} */ text) => text.charAt(0).toLowerCase() + text.slice(1);

/** The notices newSession gave out. @type {Set<string>} */
const given = new Set();
/** Whether a run's notice is newSession's, not the server's. */
export const isNewSession = (/** @type {string} */ notice) => given.has(notice);

/** The notice the first run on a new session carries, when the last one ended without the person. */
export function newSession(/** @type {Gone} */ gone) {
  const notice = t(
    gone.lost ? "session.words.aNewSessionLost" : "session.words.aNewSessionTheLastOne",
    {
      how: lower(gone.why),
      value: String(rolledBack(gone.transaction)),
    },
  );
  given.add(notice);
  return notice;
}

/**
 * The reasons a close asks about, one per session in a transaction.
 * @param {Array<{ label: string, transaction: Transaction }>} open
 */
export const reasonsOf = (open) =>
  open.map(({ label, transaction }) =>
    transaction === "failed"
      ? t("session.words.sTransactionFailedClosingItsSession", { label: String(label) })
      : t("session.words.isInATransactionClosingIts", { label: String(label) }),
  );

/** The status line's words when the desk closed a buffer whose session was in a transaction. */
export const rolledBackOnClose = (/** @type {string} */ label) =>
  t("session.words.closedItsSessionClosedWithIt", { label: String(label) });

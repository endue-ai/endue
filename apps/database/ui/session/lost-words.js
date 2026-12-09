import { t } from "../strings/index.js";

// The words of a lost PostgreSQL session (PG-105, ADR 0355): the status line when one is lost (an
// open transaction the server rolled back, with how many statements it held), the statements
// themselves in the header and in the next run's Messages, what the header adds while the app
// tries to connect again or waits for the person, what a try that connects says, and a run refused
// because its transaction went while the computer slept. Pure.

/**
 * @typedef {import("./words.js").Gone} Gone
 * @typedef {{ statements: number, texts: string[] }} Lost
 *   A transaction lost with its session: the statements it held, and their text (the first fifty).
 * @typedef {{ automatic: boolean, tries: number, max: number, waiting: boolean, gaveUp?: string }} Retry
 *   How the app connects again: on its own (`automatic`, `tries` made of `max`, `waiting` for the
 *   next), or only on the person's act; `gaveUp` says why it stopped trying on its own.
 */

/** What the server did with a transaction that was open when its session ended. */
const rolledBack = (/** @type {Gone} */ gone, /** @type {Lost | undefined} */ lost) => {
  if (gone.transaction === "idle") return "";
  return lost?.statements
    ? t("session.lostWords.theServerRolledBackItsOpenWith", { count: lost.statements })
    : t("session.lostWords.theServerRolledBackItsOpen");
};

/** The status line's words when an owner's session is lost. */
export function lostLine(
  /** @type {string} */ label,
  /** @type {Gone} */ gone,
  /** @type {Lost | undefined} */ lost = undefined,
) {
  const key =
    gone.transaction === "idle"
      ? "session.lostWords.theSessionWasLostTheNextRun"
      : "session.lostWords.theSessionWasLostReconnect";
  return t(key, { label, why: gone.why, value: rolledBack(gone, lost) });
}

/** The statements a lost transaction held, numbered, one a line. */
const listed = (/** @type {Lost} */ lost) => {
  const more = lost.statements - lost.texts.length;
  return [
    ...lost.texts.map((text, i) => `${i + 1}. ${text}`),
    ...(more > 0 ? [t("session.lostWords.andMore", { count: more })] : []),
  ].join("\n");
};

/** The header's sentence about a lost transaction's statements. */
export const lostDetail = (/** @type {Lost} */ lost) =>
  ` ${t("session.lostWords.theTransactionHeld", { count: lost.statements, list: listed(lost) })}`;

/** The notice the next run carries about the transaction lost with the last session. */
export const lostNotice = (/** @type {Lost} */ lost) =>
  t("session.lostWords.theTransactionLostWithTheLast", {
    count: lost.statements,
    list: listed(lost),
  });

/** What the header adds to a lost session: the tries on its own, or what the person can do. */
export function retryDetail(/** @type {Retry} */ retry) {
  if (!retry.automatic) return t("session.lostWords.reconnectOrTheNextRunOpens");
  if (retry.gaveUp)
    return t("session.lostWords.notConnectingAgainOnItsOwn", { gaveUp: String(retry.gaveUp) });
  return t("session.lostWords.connectingAgainOnItsOwnTry", {
    value: String(retry.tries + 1),
    max: String(retry.max),
  });
}

/** Why the tries on its own stopped. */
export const GAVE_UP = {
  tries: (/** @type {number} */ n) => t("session.lostWords.triesDidNotReach", { count: n }),
  ask: () => t("session.lostWords.connectingWouldAsk"),
};

/** The status line's words when a session opens again. */
export const connectedLine = (
  /** @type {string} */ label,
  /** @type {number | undefined} */ tries,
) =>
  tries
    ? t("session.lostWords.connectedAgain", { label, tries: String(tries) })
    : t("session.lostWords.connected", { label });

/** Why a session is lost when it did not answer after the computer slept. */
export const SLEPT = () => t("session.lostWords.theSessionDidNotAnswer");

/** A run refused because its open transaction went while the computer slept. */
export const SLEPT_REFUSED = () => t("session.lostWords.theSessionWasLostWhileThe");

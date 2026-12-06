// Scene 5's decisions, without the DOM, so vitest can test them (apps/onboarding/tests). The desk
// signs in with endue ID at auth.endue.ai (ADR 0111): account.signIn opens endue ID's page, the same
// Keycloak pages the endue.ai web uses, and account.changed says how it went. The entry copies the
// web's own (refs/auth.md §4.2): its eyebrow, headline and subtitle, and its two entry buttons.
import { SAY } from "./script.js";
import { t } from "./words.js";

/** The scope every account.* call names; the first run's manifest declares it. */
export const ACCOUNT = { permission: "account:manage" };

/**
 * An object whose every key reads message `<prefix>.<key>` in the desk's language.
 * @template {string} K
 * @param {string} prefix
 * @param {K[]} keys
 * @returns {Record<K, string>}
 */
const words = (prefix, keys) =>
  Object.defineProperties(
    {},
    Object.fromEntries(
      keys.map((key) => [key, { enumerable: true, get: () => t(`${prefix}.${key}`) }]),
    ),
  );

export const ENTRY = words("entry", [
  "eyebrow",
  "headline",
  "accent",
  "subtitle",
  "signIn",
  "create",
  "note",
  "skip",
  "offline",
  "help",
]);

export const WAITING = words("waiting", ["title", "confirm", "signUp", "openAgain", "cancel"]);

/** What the waiting card says while the code still holds but endue is slow or out of reach. */
const NOTICES = {
  "slow-down": "notice.slowDown",
  offline: "notice.offline",
  unavailable: "notice.unavailable",
};

/** What Eris says when a sign-in ends without a session, by reason (a message id). */
const FAILED = {
  expired: "say.failure",
  failed: "say.failure",
  denied: "fail.denied",
  offline: "say.offline",
  "slow-down": "fail.slowDown",
  unavailable: "fail.unavailable",
  suspended: "fail.suspended",
  "pending-approval": "fail.pendingApproval",
  "region-unavailable": "fail.regionUnavailable",
};

/** Eris's line for a sign-in that ended on `reason`, in the desk's language. */
export const failureLine = (reason) => t(FAILED[reason] ?? "say.failure");

/** The reasons a sign-in can end on. */
export const REASONS = Object.keys(FAILED);

/** The page where the code is confirmed, as people read it: `auth.endue.ai/realms/endue/device`. */
export function pageOf(signIn) {
  return (signIn?.verificationUri ?? "").replace(/^https?:\/\//, "").replace(/\/$/, "");
}

/**
 * What a change of the account from `before` (its state) to `next` means for the scene, started on
 * `screen`: the waiting card, a session (a fresh one after Create account), a failure Eris words, or
 * back to the entry after Cancel. `null` changes nothing.
 */
export function step(before, next, screen) {
  if (next.state === "signed-in") {
    if (before === "signed-in") return null;
    return { kind: "signed-in", line: screen === "sign-up" ? SAY.fresh : SAY.success };
  }
  if (next.state === "signing-in") {
    if (!next.signIn) return null;
    return {
      kind: "waiting",
      code: next.signIn.userCode,
      page: pageOf(next.signIn),
      signUp: next.signIn.screen === "sign-up",
      notice: next.reason in NOTICES ? t(NOTICES[next.reason]) : null,
    };
  }
  if (before !== "signing-in") return null;
  if (!next.reason) return { kind: "entry" };
  return failure(next.reason);
}

/** A sign-in that ended on `reason`: Eris's line, and what the button that tries again says. */
export function failure(reason) {
  const opensAgain = reason === "expired" || reason === "failed" || reason === "denied";
  return {
    kind: "failed",
    reason,
    line: failureLine(reason),
    retry: t(opensAgain ? "retry.openAgain" : "retry.tryAgain"),
  };
}

/** Three failed sign-ins bring the help line. */
export const needsHelp = (failures) => failures >= 3;

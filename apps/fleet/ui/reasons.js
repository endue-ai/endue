// Why a run in Needs you needs the person (ADR 0543): the rule that keeps it and what it waits for,
// as one of six reasons, and the notice that says so in the desk's language. A question or a result
// is cut to 300 characters, without control characters, before it goes into a notice.

/** @typedef {"approval" | "answer" | "limit" | "failed" | "quiet" | "done"} Reason */
/** @typedef {import("@endue-ai/bridge").UniversalEntry} Entry */
/** @typedef {(id: string, params?: Record<string, string | number>) => string} Words */

/** Every reason, in the order Needs you lists them. */
export const REASONS = /** @type {const} */ ([
  "approval",
  "answer",
  "limit",
  "failed",
  "quiet",
  "done",
]);
const LONGEST = 300;
// biome-ignore lint/suspicious/noControlCharactersInRegex: control characters are what it removes.
const CONTROL = /[\u0000-\u001f\u007f-\u009f]+/gu;

/**
 * The reason of a run kept by `rule`, or null for a rule that is not told (running).
 * @param {Entry} run
 * @param {string} rule
 * @returns {Reason | null}
 */
export function reasonOf(run, rule) {
  if (rule === "waiting") return run.waitingFor === "answer" ? "answer" : "approval";
  if (rule === "failed") return run.waitingFor === "limit" ? "limit" : "failed";
  if (rule === "quiet" || rule === "done") return rule;
  return null;
}

/** Text from a run, on one line of at most 300 characters. @param {unknown} value */
export function clean(value) {
  if (typeof value !== "string") return "";
  const text = value.replace(CONTROL, " ").replace(/\s+/gu, " ").trim();
  const chars = [...text];
  return chars.length > LONGEST ? `${chars.slice(0, LONGEST - 1).join("")}…` : text;
}

/** Whole minutes since an RFC 3339 time, one at least. @param {unknown} at @param {number} now */
const minutesSince = (at, now) => {
  const then = typeof at === "string" ? Date.parse(at) : Number.NaN;
  return Number.isNaN(then) ? 1 : Math.max(1, Math.floor((now - then) / 60_000));
};

/**
 * The notice of a run for its reason: its agent as the title, the reason's sentence as the body.
 * @param {Words} t
 * @param {Reason} reason
 * @param {Entry} run
 * @param {{ now: number, time(iso: string): string }} at
 * @returns {{ title: string, body: string }}
 */
export function noticeOf(t, reason, run, at) {
  const title = clean(run.agent) || clean(run.title);
  const name = clean(run.title);
  const result = clean(run.result);
  const body = (() => {
    switch (reason) {
      case "approval":
        return run.command
          ? t("notice.approval", { command: clean(run.command) })
          : t("notice.approvalThere", { title: name });
      case "answer":
        return t("notice.answer", { question: clean(run.question) || name });
      case "limit":
        return typeof run.resumesAt === "string"
          ? t("notice.limit", { time: at.time(run.resumesAt), title: name })
          : t("notice.limitBare", { title: name });
      case "failed":
        return result ? t("notice.failed", { result }) : t("notice.failedBare", { title: name });
      case "quiet":
        return t("notice.quiet", { count: minutesSince(run.activeAt, at.now), title: name });
      default:
        return result ? t("notice.done", { result }) : t("notice.doneBare", { title: name });
    }
  })();
  return { title, body: clean(body) };
}

/**
 * A reason in a word or two, as a list of runs names it.
 * @param {Words} t
 * @param {Reason} reason
 */
export function wordOf(t, reason) {
  switch (reason) {
    case "approval":
      return t("reason.approval");
    case "answer":
      return t("reason.answer");
    case "limit":
      return t("reason.limit");
    case "failed":
      return t("reason.failed");
    case "quiet":
      return t("reason.quiet");
    default:
      return t("reason.done");
  }
}

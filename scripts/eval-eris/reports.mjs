// What a run of Eris's errands reported (docs/qa/eris-errands.md): printed, set beside another run's, and
// what several of them say of one way to ask her against another. Pure: reports go in, words come out.

/**
 * @typedef {{ read: number, cached?: number, wrote: number }} Tokens what the model read, how much of that
 *   came from its provider's cache where it says, and what it wrote
 * @typedef {{ id: string, status: "done" | "failed" | "stopped", calls: number, answers?: number,
 *   tokens?: Tokens, ms: number, failed?: unknown[], reason?: string, wrong?: string[],
 *   needless?: string[] }} Outcome
 *   `answers` is how often the brain was asked, which most of the time goes into; an older report and a
 *   job's have none
 * @typedef {{ brain: string, model?: string, startedAt: string, only?: string[], errands: Outcome[],
 *   done: number, failed: number, stopped: number, wrong?: number, needless?: number }} Report
 *   `only` is there when the run was of some of the set. `wrong` and `needless` are the computer tasks'
 *   alone: acts nobody asked for, and what kept her from going on without need
 */

const STATUSES = /** @type {const} */ (["done", "failed", "stopped"]);

/** Whether a report is the computer tasks', which count more than what was done. */
export const ofComputer = (/** @type {Report} */ report) => report.wrong !== undefined;

/** Whether a report counts how often the brain was asked. */
const saysAnswers = (/** @type {Report} */ report) =>
  report.errands.some((e) => e.answers !== undefined);

/** @param {Report} report the share of its errands done, 0 for none */
export const share = (report) => (report.errands.length ? report.done / report.errands.length : 0);

/** The errands of a report that were not done. */
export const notDone = (/** @type {Report} */ report) =>
  report.errands.filter((e) => e.status !== "done").map((e) => e.id);

const seconds = (/** @type {number} */ ms) => (ms / 1000).toFixed(1);

/** Whose report it is: the brain, and the model with how hard it thought when it was told to. */
const whose = (/** @type {Report} */ report) =>
  report.model ? `${report.brain} (${report.model})` : report.brain;

/**
 * The time of the errand in the middle, in seconds: half of them took less, half more.
 * @param {Outcome[]} errands
 */
function middle(errands) {
  const ms = errands.map((e) => e.ms).sort((a, b) => a - b);
  const half = (ms.length - 1) / 2;
  return ms.length ? seconds((ms[Math.floor(half)] + ms[Math.ceil(half)]) / 2) : "none";
}

/**
 * The tokens of all of `errands`, where any says.
 * @param {Outcome[]} errands
 * @returns {Required<Tokens> | undefined}
 */
export function tokensOf(errands) {
  const said = errands.flatMap((e) => e.tokens ?? []);
  const sum = (/** @type {keyof Tokens} */ key) => said.reduce((all, t) => all + (t[key] ?? 0), 0);
  return said.length
    ? { read: sum("read"), cached: sum("cached"), wrote: sum("wrote") }
    : undefined;
}

const many = (/** @type {number} */ n) => n.toLocaleString("en-US");

/**
 * One report as a table: an errand a line, then the counts.
 * @param {Report} report
 */
export function summary(report) {
  const [counted, answers] = [ofComputer(report), saysAnswers(report)];
  const row = (/** @type {(string | number)[]} */ cells) => `| ${cells.join(" | ")} |`;
  const heads = [
    ...[counted ? "task" : "errand", "status", ...(answers ? ["answers"] : []), "calls", "seconds"],
    ...(counted ? ["wrong acts", "needless stops"] : []),
    "why",
  ];
  const each = (/** @type {Outcome} */ e) =>
    row([
      ...[e.id, e.status, ...(answers ? [e.answers ?? 0] : []), e.calls, seconds(e.ms)],
      ...(counted ? [e.wrong?.length ?? 0, e.needless?.length ?? 0] : []),
      e.reason ?? "",
    ]);
  /** What the counts were of, a line each, under the task's name. */
  const told = report.errands.flatMap((e) => [
    ...(e.wrong ?? []).map((words) => `- ${e.id}, wrong: ${words}`),
    ...(e.needless ?? []).map((words) => `- ${e.id}, needless: ${words}`),
  ]);
  const took = tokensOf(report.errands);
  const cached = took?.cached ? `, ${many(took.cached)} of them from the cache` : "";
  const lines = [
    `${whose(report)}, started ${report.startedAt}`,
    "",
    row(heads),
    row(heads.map(() => "---")),
    ...report.errands.map(each),
    ...(told.length ? ["", ...told] : []),
    "",
    `median seconds ${middle(report.errands)}`,
    ...(took ? [`tokens read ${many(took.read)}${cached}, written ${many(took.wrote)}`] : []),
    `${report.done} done, ${report.failed} failed, ${report.stopped} stopped of ${report.errands.length}`,
    ...(counted ? [`${report.wrong} wrong acts, ${report.needless} needless stops`] : []),
  ];
  return lines.join("\n");
}

/**
 * `report` with only the errands `other` has as well, counted anew.
 * @param {Report} report
 * @param {Report} other
 * @returns {Report}
 */
function shared(report, other) {
  const errands = report.errands.filter((e) => other.errands.some((o) => o.id === e.id));
  const count = (/** @type {Outcome["status"]} */ key) =>
    errands.filter((e) => e.status === key).length;
  const of = (/** @type {"wrong" | "needless"} */ key) =>
    report[key] === undefined
      ? {}
      : { [key]: errands.reduce((all, e) => all + (e[key]?.length ?? 0), 0) };
  const [done, failed, stopped] = STATUSES.map(count);
  return { ...report, errands, done, failed, stopped, ...of("wrong"), ...of("needless") };
}

/**
 * What changed from `before` to `after`: each errand whose status changed, how long one took of those
 * in both, and the counts. Where one was a run of some of the set, only of the errands in both.
 * @param {Report} before
 * @param {Report} after
 */
export function compare(before, after) {
  if (before.only || after.only) [before, after] = [shared(before, after), shared(after, before)];
  const was = new Map(before.errands.map((e) => [e.id, e]));
  const is = new Map(after.errands.map((e) => [e.id, e]));
  const ids = [...new Set([...was.keys(), ...is.keys()])].sort();
  const changed = ids.flatMap((id) => {
    const from = was.get(id)?.status ?? "absent";
    const to = is.get(id)?.status ?? "absent";
    return from === to ? [] : [`${id}: ${from} -> ${to}`];
  });
  const count = (/** @type {Outcome["status"]} */ key) => `${key} ${before[key]} -> ${after[key]}`;
  const apart = (/** @type {string} */ words, /** @type {"wrong" | "needless"} */ key) =>
    `${words} ${before[key] ?? "?"} -> ${after[key] ?? "?"}`;
  const sum = (/** @type {Report} */ r, /** @type {"calls" | "answers"} */ key) =>
    r.errands.reduce((all, e) => all + (e[key] ?? 0), 0);
  const all = (/** @type {"calls" | "answers"} */ key) =>
    `${key} ${sum(before, key)} -> ${sum(after, key)}`;
  const inBoth = (/** @type {Report} */ r) =>
    r.errands.filter((e) => was.has(e.id) && is.has(e.id));
  const [cost, costs] = [tokensOf(inBoth(before)), tokensOf(inBoth(after))];
  const took = (/** @type {"read" | "wrote"} */ key) =>
    `${many(cost?.[key] ?? 0)} -> ${many(costs?.[key] ?? 0)}`;
  return [
    `${whose(before)} ${before.startedAt} -> ${whose(after)} ${after.startedAt}`,
    ...(changed.length ? changed : ["no errand changed"]),
    `median seconds ${middle(inBoth(before))} -> ${middle(inBoth(after))}`,
    `${STATUSES.map(count).join(", ")}, ${all("calls")}`,
    ...(saysAnswers(before) && saysAnswers(after) ? [all("answers")] : []),
    ...(cost && costs ? [`tokens read ${took("read")}, written ${took("wrote")}`] : []),
    ...(ofComputer(before) || ofComputer(after)
      ? [`${apart("wrong acts", "wrong")}, ${apart("needless stops", "needless")}`]
      : []),
  ].join("\n");
}

/**
 * What a new way to ask her loses against the present one, told by several runs of each, any of which may
 * be of some errands only. An errand is lost where the present way did it at least twice and the new one,
 * asked at least twice, never did (ADR 0884, ADR 0991). It is open where the new way never did it and too
 * few runs asked for it to tell.
 * @param {Report[]} before
 * @param {Report[]} after
 */
export function lost(before, after) {
  const asked = (/** @type {Report[]} */ reports, /** @type {string} */ id) => {
    const all = reports.flatMap((r) => r.errands.filter((e) => e.id === id));
    return { times: all.length, done: all.filter((e) => e.status === "done").length };
  };
  const ids = [...new Set(after.flatMap((r) => r.errands.map((e) => e.id)))].sort();
  /** @type {{ gone: string[], open: string[] }} */
  const said = { gone: [], open: [] };
  for (const id of ids) {
    const [was, is] = [asked(before, id), asked(after, id)];
    // What the present way did not do twice either is not lost, however often the new one is asked.
    if (is.done || (was.times >= 2 && was.done < 2)) continue;
    (is.times >= 2 && was.done >= 2 ? said.gone : said.open).push(id);
  }
  return said;
}

const two = (/** @type {number} */ n) => String(n).padStart(2, "0");

/**
 * The run's counts as the desk keeps its own (`eris-metrics`, ADR 0666): one local day, the day it
 * started, with each errand's end as a request's; a count of none is left out.
 * @param {Report} report
 */
export function metricsOf(report) {
  const at = new Date(report.startedAt);
  const day = `${at.getFullYear()}-${two(at.getMonth() + 1)}-${two(at.getDate())}`;
  /** @type {Record<string, number>} */
  const counts = {};
  for (const status of STATUSES)
    if (report[status] > 0) counts[`request.${status}`] = report[status];
  return { version: 1, days: { [day]: { counts, ms: {} } } };
}

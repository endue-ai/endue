// The rules a notice comes from, as data in `endue.traffic.rules`, each on or off; none is on while
// `endue.traffic.notices` is off. And what each one finds in a look: an owner at a network or in a
// country outside its usual set, a run with agent access reaching out of its project's, an upload
// over a threshold, an address the person listed.
import { HOUR, MINUTE } from "./journal-lines.js";
import { inAny, isAddress } from "./zones.js";

export const RULES = /** @type {const} */ ([
  "newNetwork",
  "newCountry",
  "largeUpload",
  "runReachingOut",
  "listed",
]);
/** @typedef {typeof RULES[number]} Rule */

/** The rules that warn; the others inform. */
export const WARNING = new Set(["runReachingOut", "listed"]);

/**
 * @typedef {{ newNetwork: { on: boolean }, newCountry: { on: boolean },
 *   largeUpload: { on: boolean, megabytes: number, minutes: number }, runReachingOut: { on: boolean },
 *   listed: { on: boolean, addresses: string[] } }} Rules
 */

/** What the setting holds, read with its defaults: every rule off, 50 MB in 5 minutes, no address. */
export function rulesOf(/** @type {any} */ value, notices = true) {
  const at = value && typeof value === "object" ? value : {};
  const on = (/** @type {string} */ rule) => notices && at[rule]?.on === true;
  const whole = (/** @type {unknown} */ n, /** @type {number} */ most, /** @type {number} */ or) =>
    Number.isInteger(n) && Number(n) >= 1 && Number(n) <= most ? Number(n) : or;
  const listed = Array.isArray(at.listed?.addresses) ? at.listed.addresses : [];
  return /** @type {Rules} */ ({
    newNetwork: { on: on("newNetwork") },
    newCountry: { on: on("newCountry") },
    largeUpload: {
      on: on("largeUpload"),
      megabytes: whole(at.largeUpload?.megabytes, 100_000, 50),
      minutes: whole(at.largeUpload?.minutes, 60, 5),
    },
    runReachingOut: { on: on("runReachingOut") },
    listed: { on: on("listed"), addresses: listed.filter((one) => typeof one === "string") },
  });
}

/** The setting with every rule on and what else it held: the one switch, the first time. */
export function allOn(/** @type {any} */ value) {
  const at = value && typeof value === "object" ? value : {};
  return Object.fromEntries(RULES.map((rule) => [rule, { ...at[rule], on: true }]));
}

/** Whether any rule is on. @param {Rules} rules */
export const anyOn = (rules) => RULES.some((rule) => rules[rule].on);

/**
 * The ranges a person listed: an address, or one with its bits (`203.0.113.0/24`, `2001:db8::/32`).
 * @param {string[]} listed @returns {Array<[string, number]>}
 */
export function rangesOf(listed) {
  /** @type {Array<[string, number]>} */
  const ranges = [];
  for (const text of listed) {
    const [first = "", bits] = text.trim().split("/");
    if (!isAddress(first)) continue;
    const most = first.includes(":") ? 128 : 32;
    const counted = bits === undefined ? most : Number(bits);
    if (Number.isInteger(counted) && counted >= 0 && counted <= most) ranges.push([first, counted]);
  }
  return ranges;
}

/** Whether an address is one the person listed. @param {string} address @param {Array<[string, number]>} ranges */
export const isListed = (address, ranges) => ranges.length > 0 && inAny(address, ranges);

/**
 * The bytes an owner sent to one address in the last `minutes` of the journal, the open minute's so
 * far with them, by the owner and address's place.
 * @param {import("./journal-lines.js").Place[]} lines
 * @param {(line: import("./journal-lines.js").Place) => string} idOf
 */
export function sentBy(lines, idOf) {
  /** @type {Map<string, number>} */
  const sums = new Map();
  for (const line of lines) {
    const id = idOf(line);
    sums.set(id, (sums.get(id) ?? 0) + (line.bytesOut ?? 0));
  }
  return sums;
}

/** The window of journal a large upload is summed over. @param {Rules} rules @param {number} now */
export const uploadSpan = (rules, now) => ({
  from: Math.floor(now / MINUTE) * MINUTE - (rules.largeUpload.minutes - 1) * MINUTE,
  to: now + MINUTE,
  bytes: rules.largeUpload.megabytes * 1_000_000,
});

/** One notice per owner and rule an hour at most. */
export const QUIET_MS = HOUR;

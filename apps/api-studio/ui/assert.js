// Assertions without code: a row reads a value from the response (the same expressions captures
// use), applies an operator and compares with an expected value, which may hold {{variables}}
// and is read as a number, true/false/null, JSON or text. Each gives a pass or a failure.

import { read } from "./expr.js";

/** @typedef {import("./model.js").Assertion} Assertion @typedef {import("./send.js").Response} Response */

/** Operators: id, whether it takes a value, its sign; the catalog names one without (`assert.op.eq`). */
export const OPS = /** @type {[id: string, takes: boolean, sign?: string][]} */ ([
  ["eq", true],
  ["neq", true],
  ["gt", true, ">"],
  ["gte", true, "≥"],
  ["lt", true, "<"],
  ["lte", true, "≤"],
  ["contains", true],
  ["notContains", true],
  ["startsWith", true],
  ["endsWith", true],
  ["matches", true],
  ["in", true],
  ["length", true],
  ["isEmpty", false],
  ["isNotEmpty", false],
  ["isDefined", false],
  ["isUndefined", false],
  ["isNull", false],
  ["isTruthy", false],
  ["isFalsy", false],
  ["isNumber", false],
  ["isString", false],
  ["isBoolean", false],
  ["isArray", false],
  ["isObject", false],
]);

/** Why a check failed, for agents; the page says the catalog's `assert.fail.*`, the same in English. */
export const FAILED = /** @type {Record<string, string>} */ ({
  eq: "expected {want}, got {got}",
  neq: "expected anything but {want}",
  compare: "expected {op} {want}, got {got}",
  numbers: "cannot compare {got} with {want} as numbers",
  contains: "{got} does not contain {want}",
  notContains: "{got} contains {want}",
  startsWith: "{got} does not start with {want}",
  endsWith: "{got} does not end with {want}",
  matches: "{got} does not match {want}",
  regex: "{want} is not a regular expression",
  in: "{got} is not one of {want}",
  length: "expected length {want}, got {got}",
  noLength: "expected length {want}, got no length",
  isEmpty: "{got} is not empty",
  isNotEmpty: "{got} is empty",
  isDefined: "{target} is not there",
  isUndefined: "{target} is there: {got}",
  isNull: "expected null, got {got}",
  isTruthy: "{got} is falsy",
  isFalsy: "{got} is truthy",
  isNumber: "expected a number, got {got}",
  isString: "expected a string, got {got}",
  isBoolean: "expected a boolean, got {got}",
  isArray: "expected an array, got {got}",
  isObject: "expected an object, got {got}",
  unknown: "unknown operator {op}",
});

/** An expected value as typed: numbers, booleans, null, JSON, "quoted" text, else text. @param {string} text */
export function expected(text) {
  const t = text.trim();
  if (t === "") return "";
  if (/^-?\d+(\.\d+)?([eE][+-]?\d+)?$/.test(t)) return Number(t);
  if (t === "true" || t === "false") return t === "true";
  if (t === "null") return null;
  if (/^["[{]/.test(t)) {
    try {
      return JSON.parse(t);
    } catch {
      return t;
    }
  }
  return t;
}

/** A value as text; undefined when there is none. @param {unknown} v */
const show = (v) => (v === undefined ? undefined : (JSON.stringify(v) ?? String(v)));
/** @param {unknown} a @param {unknown} b */
const same = (a, b) => {
  if (typeof a === "number" && typeof b === "string" && b.trim() !== "" && !Number.isNaN(Number(b)))
    return a === Number(b);
  if (typeof b === "number" && typeof a === "string" && a.trim() !== "" && !Number.isNaN(Number(a)))
    return Number(a) === b;
  return JSON.stringify(a) === JSON.stringify(b);
};
/** @param {unknown} v */
const size = (v) =>
  typeof v === "string" || Array.isArray(v)
    ? v.length
    : v && typeof v === "object"
      ? Object.keys(v).length
      : undefined;

/**
 * Check one assertion on a response. `message` is the failure in English, for agents; the page
 * words `said` (result-words.js).
 * @param {Assertion} a @param {Response} res @param {(text: string) => string} fill
 * @returns {{ ok: boolean, message: string, said: import("./result-words.js").Said, actual?: unknown }}
 */
export function check(a, res, fill) {
  /** @type {unknown} */
  let actual;
  try {
    actual = read(a.target, res);
  } catch (error) {
    const { message, said } = /** @type {import("./expr.js").Unreadable} */ (error);
    return { ok: false, message, said };
  }
  const want = expected(fill(a.value));
  const sign = OPS.find(([id]) => id === a.op)?.[2];
  const params = { target: a.target, op: sign ?? a.op, want: show(want), got: show(actual) };
  const pass = {
    ...{ ok: true, message: "", actual },
    said: { id: `assert.pass.${sign ? "compare" : a.op}`, params },
  };
  const fail = (/** @type {string} */ why, /** @type {Partial<typeof params>} */ over = {}) => {
    const all = /** @type {Record<string, string | undefined>} */ ({ ...params, ...over });
    const message = FAILED[why]?.replace(/\{(\w+)\}/g, (_, name) => all[name] ?? "nothing") ?? why;
    return { ok: false, message, said: { id: `assert.fail.${why}`, params: all }, actual };
  };
  const when = (/** @type {boolean} */ ok) => (ok ? pass : fail(a.op));
  const num = (/** @type {unknown} */ v) =>
    typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v) : Number.NaN;
  const text = (/** @type {unknown} */ v) =>
    typeof v === "string" ? v : (JSON.stringify(v) ?? "");
  switch (a.op) {
    case "eq":
      return when(same(actual, want));
    case "neq":
      return when(!same(actual, want));
    case "gt":
    case "gte":
    case "lt":
    case "lte": {
      const x = num(actual);
      const y = num(want);
      if (Number.isNaN(x) || Number.isNaN(y)) return fail("numbers");
      const ok = a.op === "gt" ? x > y : a.op === "gte" ? x >= y : a.op === "lt" ? x < y : x <= y;
      return ok ? pass : fail("compare", { want: String(y), got: String(x) });
    }
    case "contains":
    case "notContains": {
      const has = Array.isArray(actual)
        ? actual.some((x) => same(x, want))
        : text(actual).includes(text(want));
      return when(has === (a.op === "contains"));
    }
    case "startsWith":
      return when(text(actual).startsWith(text(want)));
    case "endsWith":
      return when(text(actual).endsWith(text(want)));
    case "matches": {
      try {
        const m = /^\/(.*)\/([gimsuy]*)$/.exec(String(want));
        const re = m ? new RegExp(m[1] ?? "", m[2]) : new RegExp(String(want));
        return re.test(text(actual)) ? pass : fail("matches", { want: String(want) });
      } catch {
        return fail("regex", { want: String(want) });
      }
    }
    case "in": {
      const list = Array.isArray(want)
        ? want
        : String(want)
            .split(",")
            .map((s) => expected(s));
      return list.some((x) => same(actual, x)) ? pass : fail("in", { want: show(list) });
    }
    case "length": {
      const n = size(actual);
      if (n === num(want)) return pass;
      return n === undefined ? fail("noLength") : fail("length", { got: String(n) });
    }
    case "isEmpty":
      return when(size(actual) === 0 || actual === "");
    case "isNotEmpty":
      return when((size(actual) ?? 0) > 0);
    case "isDefined":
      return when(actual !== undefined);
    case "isUndefined":
      return when(actual === undefined);
    case "isNull":
      return when(actual === null);
    case "isTruthy":
      return when(!!actual);
    case "isFalsy":
      return when(!actual);
    case "isNumber":
    case "isString":
    case "isBoolean":
      return when(typeof actual === a.op.slice(2).toLowerCase());
    case "isArray":
      return when(Array.isArray(actual));
    case "isObject":
      return when(actual !== null && typeof actual === "object" && !Array.isArray(actual));
    default:
      return fail("unknown");
  }
}

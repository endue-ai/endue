// Conditions on an entry (ItemCondition of specs/item/v0, as an items query's where): what an
// attention rule keeps, which field line shows and which action is offered. Values read the clock
// ({now}) and the view's params ({params.<name>}) as an items source's do; the entry carries the
// field `rule` (the attention rule that kept it) and `seen` (the view's mark) beside its own.
import type { ItemCondition } from "@endue-ai/bridge";
import { valueAt } from "./rows";

/** What a condition's value may read. */
export interface ConditionScope {
  /** Milliseconds since the epoch: {now}. */
  now: number;
  params?: Record<string, unknown>;
}

const PARAM = /^\{params\.([a-z][a-zA-Z0-9]*)\}$/;
const INSTANT = /^\d{4}-\d{2}-\d{2}(T[\d:.]+(Z|[+-]\d{2}:?\d{2})?)?$/;

/** A condition's value with {now} and {params.<name>} read. */
export function conditionValue(value: unknown, scope: ConditionScope): unknown {
  if (typeof value !== "string") return value;
  if (value === "{now}") return new Date(scope.now).toISOString();
  const param = PARAM.exec(value);
  return param ? scope.params?.[param[1] ?? ""] : value;
}

/** A value as a number to compare: a number, or an instant's milliseconds. */
function comparable(value: unknown): number | string | undefined {
  if (typeof value === "number") return value;
  if (typeof value !== "string") return undefined;
  if (INSTANT.test(value)) {
    const at = Date.parse(value);
    if (!Number.isNaN(at)) return at;
  }
  return value;
}

function same(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (a === undefined || a === null || b === undefined || b === null) return false;
  if (typeof a === "object" || typeof b === "object")
    return JSON.stringify(a) === JSON.stringify(b);
  const ca = comparable(a);
  const cb = comparable(b);
  return typeof ca === "number" && typeof cb === "number" ? ca === cb : String(a) === String(b);
}

function order(a: unknown, b: unknown): number | undefined {
  const ca = comparable(a);
  const cb = comparable(b);
  if (ca === undefined || cb === undefined) return undefined;
  if (typeof ca === "number" && typeof cb === "number") return ca - cb;
  return String(ca).localeCompare(String(cb));
}

/** Whether one condition holds on `record`. */
export function holdsOne(
  record: Record<string, unknown>,
  condition: ItemCondition,
  scope: ConditionScope,
): boolean {
  const field = valueAt(record, condition.field);
  const value = conditionValue(condition.value, scope);
  switch (condition.op) {
    case "eq":
      return same(field, value);
    case "ne":
      return !same(field, value);
    case "lt":
    case "lte":
    case "gt":
    case "gte": {
      const by = order(field, value);
      if (by === undefined || Number.isNaN(by)) return false;
      if (condition.op === "lt") return by < 0;
      if (condition.op === "lte") return by <= 0;
      return condition.op === "gt" ? by > 0 : by >= 0;
    }
    case "in":
      return Array.isArray(value) && value.some((each) => same(field, each));
    case "contains":
      if (Array.isArray(field)) return field.some((each) => same(each, value));
      return typeof field === "string" && typeof value === "string" && field.includes(value);
    case "exists": {
      const there = field !== undefined && field !== null && field !== "";
      return value === false ? !there : there;
    }
    default:
      return false;
  }
}

/** Whether every condition holds; none is always. */
export function holds(
  record: Record<string, unknown>,
  conditions: readonly ItemCondition[] | undefined,
  scope: ConditionScope,
): boolean {
  return (conditions ?? []).every((condition) => holdsOne(record, condition, scope));
}

// The attention presentation without a DOM: what needs the person (Needs you). The view's
// options.rules are taken in order; an entry is drawn under the first rule that keeps it, each rule's
// entries oldest first by its since field, and an entry no rule keeps is left out. A rule with after
// keeps an entry only once that many minutes have passed since that field, so the model says when the
// clock alone will change it next. Rules with counts: false are drawn under the others and counted
// in no number.
import type { UniversalMinutes, UniversalRule } from "@endue-ai/bridge";
import { type ConditionScope, conditionValue, holds } from "./conditions";
import { type UniversalRow, valueAt } from "./rows";
import { whenOf } from "./time";

/** One entry as attention draws it: its row, the rule that kept it and when its wait began. */
export interface AttentionEntry {
  row: UniversalRow;
  rule: string;
  /** Whether the person has seen it (the view's seen mark). */
  seen: boolean;
  /** Milliseconds since the epoch of the rule's since field. */
  since?: number;
}

export interface AttentionGroup {
  rule: UniversalRule;
  entries: AttentionEntry[];
}

export interface AttentionModel {
  /** The rules in order, each with the entries it kept (none left out). */
  groups: AttentionGroup[];
  /** The entries of the counting rules, in drawing order; then the others'. */
  needs: AttentionEntry[];
  rest: AttentionEntry[];
  /** How many entries each counting rule kept, by its id. */
  counts: Record<string, number>;
  total: number;
  /** The next time a rule's after lets an entry in, on the clock alone. */
  changesAt?: number;
}

export interface AttentionScope extends ConditionScope {
  /** Whether the person has seen a row (the view's seen mark). */
  seen?(row: UniversalRow): boolean;
}

/** A rule's after as minutes: its number, or the param it names; none when it names nothing. */
export function minutesOf(after: UniversalMinutes | undefined, scope: ConditionScope): number {
  if (after === undefined) return 0;
  const value = typeof after === "number" ? after : conditionValue(after, scope);
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

/** The fields conditions read on a row: its entry, and the view's seen mark. */
export function recordOf(row: UniversalRow, seen: boolean, rule?: string): Record<string, unknown> {
  return { ...row.entry, seen, ...(rule ? { rule } : {}) };
}

/** What needs the person, from the rows of a view with these rules. */
export function attentionOf(
  rows: readonly UniversalRow[],
  rules: readonly UniversalRule[],
  scope: AttentionScope,
): AttentionModel {
  const groups: AttentionGroup[] = rules.map((rule) => ({ rule, entries: [] }));
  let changesAt: number | undefined;
  for (const row of rows) {
    const seen = scope.seen?.(row) ?? false;
    const record = recordOf(row, seen);
    for (const group of groups) {
      const { rule } = group;
      if (!holds(record, rule.where, scope)) continue;
      const since = rule.since ? whenOf(valueAt(row.entry, rule.since))?.at : undefined;
      const wait = minutesOf(rule.after, scope) * 60_000;
      if (wait > 0) {
        // Without the time to count from, the wait never passes.
        if (since === undefined) continue;
        if (scope.now - since < wait) {
          changesAt = Math.min(changesAt ?? Number.POSITIVE_INFINITY, since + wait);
          continue;
        }
      }
      group.entries.push({ row, rule: rule.id, seen, ...(since === undefined ? {} : { since }) });
      break;
    }
  }
  for (const group of groups) {
    if (!group.rule.since) continue;
    group.entries.sort((a, b) => {
      if (a.since === undefined || b.since === undefined)
        return a.since === b.since ? a.row.index - b.row.index : a.since === undefined ? 1 : -1;
      return a.since - b.since || a.row.index - b.row.index;
    });
  }
  const counting = groups.filter((g) => g.rule.counts !== false);
  const counts = Object.fromEntries(counting.map((g) => [g.rule.id, g.entries.length]));
  return {
    groups,
    needs: counting.flatMap((g) => g.entries),
    rest: groups.filter((g) => g.rule.counts === false).flatMap((g) => g.entries),
    counts,
    total: counting.reduce((sum, g) => sum + g.entries.length, 0),
    ...(changesAt === undefined ? {} : { changesAt }),
  };
}

/** Whether an action (or a field line) with these conditions is offered on an entry. */
export function offered(
  when: Parameters<typeof holds>[1],
  row: UniversalRow,
  context: { rule?: string; seen?: boolean },
  scope: ConditionScope,
): boolean {
  return holds(recordOf(row, context.seen ?? false, context.rule), when, scope);
}

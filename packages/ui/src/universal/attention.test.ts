import type { UniversalAction, UniversalData, UniversalRule } from "@endue-ai/bridge";
import { describe, expect, it } from "vitest";
import { attentionOf, offered, rowsOf } from "./index";

const NOW = Date.parse("2026-11-04T10:00:00Z");
const ago = (minutes: number) => new Date(NOW - minutes * 60_000).toISOString();
const data: UniversalData = {
  entries: [
    { id: "r1", status: "running", activeAt: ago(3) },
    { id: "r2", status: "waiting", activeAt: ago(5), approval: "a-2" },
    { id: "r3", status: "done", end: ago(1) },
    { id: "r4", status: "waiting", activeAt: ago(20), question: "Which branch?" },
    { id: "r5", status: "failed", end: ago(30) },
    { id: "r6", status: "running", activeAt: ago(12) },
    { id: "r7", status: "cancelled" },
    { id: "r8", status: "done", end: ago(40) },
  ],
};
const rules: UniversalRule[] = [
  { id: "waiting", where: [{ field: "status", op: "eq", value: "waiting" }], since: "activeAt" },
  {
    id: "failed",
    where: [
      { field: "status", op: "eq", value: "failed" },
      { field: "seen", op: "ne", value: true },
    ],
    since: "end",
  },
  {
    id: "quiet",
    where: [{ field: "status", op: "eq", value: "running" }],
    since: "activeAt",
    after: "{params.quiet}",
  },
  {
    id: "done",
    where: [
      { field: "status", op: "eq", value: "done" },
      { field: "seen", op: "ne", value: true },
    ],
    since: "end",
  },
  { id: "running", where: [{ field: "status", op: "eq", value: "running" }], counts: false },
];

describe("attention", () => {
  it("lists each entry under the first rule that keeps it, the longest wait first", () => {
    const rows = rowsOf(data);
    const seen = new Set(["r8"]);
    const scope = {
      now: NOW,
      params: { quiet: 10 },
      seen: (row: { id: string }) => seen.has(row.id),
    };
    const model = attentionOf(rows, rules, scope);
    const ids = (entries: { row: { id: string } }[]) => entries.map((e) => e.row.id);
    // Waiting oldest first, then failed, the run quiet for 12 minutes, the done one not seen.
    expect(ids(model.needs)).toEqual(["r4", "r2", "r5", "r6", "r3"]);
    expect(model.needs.map((e) => e.rule)).toEqual([
      "waiting",
      "waiting",
      "failed",
      "quiet",
      "done",
    ]);
    // The run active 3 minutes ago is not quiet yet: it falls to the rule that does not count.
    expect(ids(model.rest)).toEqual(["r1"]);
    expect(model.counts).toEqual({ waiting: 2, failed: 1, quiet: 1, done: 1 });
    expect(model.total).toBe(5);
    // r1 turns quiet ten minutes after its last step: the clock alone changes the list then.
    expect(model.changesAt).toBe(NOW + 7 * 60_000);
    const later = attentionOf(rows, rules, { ...scope, now: NOW + 7 * 60_000 });
    expect(ids(later.groups[2]?.entries ?? [])).toEqual(["r6", "r1"]);
    expect(later.rest).toEqual([]);
    // A number of minutes reads as the param does; without one, the rule waits for nothing.
    const fixed = rules.map((r) => (r.id === "quiet" ? { ...r, after: 15 } : r));
    expect(ids(attentionOf(rows, fixed, scope).groups[2]?.entries ?? [])).toEqual([]);
    expect(ids(attentionOf(rows, rules, { now: NOW }).groups[2]?.entries ?? [])).toEqual([
      "r6",
      "r1",
    ]);
  });

  it("offers an action only where its conditions hold", () => {
    const rows = rowsOf(data);
    const scope = { now: NOW, params: { quiet: 10 } };
    const review: UniversalAction = {
      command: "example.review",
      when: [{ field: "approval", op: "exists" }],
    };
    const dismiss: UniversalAction = {
      command: "example.dismiss",
      when: [
        { field: "rule", op: "in", value: ["failed", "done"] },
        { field: "seen", op: "ne", value: true },
      ],
    };
    const open: UniversalAction = { command: "example.open" };
    const on = (action: UniversalAction, id: string, rule: string, seen = false) => {
      const row = rows.find((r) => r.id === id);
      if (!row) throw new Error(id);
      return offered(action.when, row, { rule, seen }, scope);
    };
    expect(on(review, "r2", "waiting")).toBe(true);
    expect(on(review, "r4", "waiting")).toBe(false);
    expect(on(dismiss, "r5", "failed")).toBe(true);
    expect(on(dismiss, "r5", "failed", true)).toBe(false);
    expect(on(dismiss, "r6", "quiet")).toBe(false);
    expect(on(open, "r7", "")).toBe(true);
  });
});

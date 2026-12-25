// A plan's numbers in words, for the views (view-plan*.js) and the compare panel: times, counts,
// a node's rows against its estimate, its buffers, and the statement's totals. Pure.

import { number, t } from "../strings/index.js";

/**
 * @typedef {import("./node.js").PlanNode} PlanNode
 * @typedef {import("./node.js").Buffers} Buffers
 * @typedef {import("./node.js").Summary} Summary
 */

const fixed = (/** @type {number} */ n, /** @type {number} */ digits) =>
  number(n, { maximumFractionDigits: digits });

/** A count, rounded. */
export const count = (/** @type {number} */ n) => number(Math.round(n));

/** Milliseconds, with fewer digits as they grow. */
export const ms = (/** @type {number} */ n) =>
  `${n >= 100 ? count(n) : n >= 10 ? fixed(n, 1) : fixed(n, 2)} ms`;

/** A cost as the planner prints it. */
export const costText = (/** @type {number} */ n) => (n >= 100 ? count(n) : fixed(n, 2));

/** "1,980 rows". */
export const actualText = (/** @type {number} */ n) =>
  t("explain.words.rows", { count: Math.round(n) });

/** "est. 2 × 666 loops → 1,980 rows", "est. 120 rows", or "1,980 rows". */
export function rowsText(/** @type {PlanNode} */ n) {
  const estimate = n.rows !== null ? Math.round(n.rows) : null;
  if (n.loops === 0)
    return estimate === null
      ? t("explain.words.neverRan")
      : t("explain.words.estimatedNeverRan", { count: estimate });
  if (n.actualRows === null)
    return estimate === null ? "" : t("explain.words.estimated", { count: estimate });
  if (estimate === null) return actualText(n.actualRows);
  const loops = n.loops ?? 1;
  return t(loops > 1 ? "explain.words.estimatedLoopsActual" : "explain.words.estimatedActual", {
    estimate,
    loops,
    count: Math.round(n.actualRows),
  });
}

/** "own 1.2 ms of 4.5 ms", when the statement ran with TIMING. */
export function timeText(/** @type {PlanNode} */ n) {
  if (n.time === null) return "";
  return n.children.length && n.ownTime !== null
    ? t("explain.words.ownOf", { own: ms(n.ownTime), total: ms(n.time) })
    : ms(n.time);
}

/** "hit 1,204 · read 33 · temp written 155", the counts that are not zero, in EXPLAIN's words. */
export function buffersText(/** @type {Buffers | null} */ b) {
  if (!b) return "";
  const parts = [
    ["hit", b.sharedHit],
    ["read", b.sharedRead],
    ["dirtied", b.sharedDirtied],
    ["written", b.sharedWritten],
    ["local hit", b.localHit],
    ["local read", b.localRead],
    ["temp read", b.tempRead],
    ["temp written", b.tempWritten],
  ].filter(([, n]) => Number(n) > 0);
  return parts.map(([name, n]) => `${name} ${count(Number(n))}`).join(" · ");
}

/** The statement's totals, each as a label and a value; none when the plan has no summary. */
export function totals(/** @type {PlanNode} */ root) {
  const s = root.summary;
  /** @type {[string, string][]} */
  const out = [];
  if (!s) return out;
  if (s.planning !== null) out.push([t("explain.words.planning"), ms(s.planning)]);
  if (s.execution !== null) out.push([t("explain.words.execution"), ms(s.execution)]);
  const buffers = buffersText(s.buffers);
  if (buffers) out.push([t("plan.columnBuffers"), buffers]);
  const planned = buffersText(s.planningBuffers);
  if (planned) out.push([t("explain.words.planningBuffers"), planned]);
  if (s.wal && (s.wal.records || s.wal.bytes))
    out.push([
      "WAL",
      t(s.wal.fpi ? "explain.words.walWithPages" : "explain.words.wal", {
        records: s.wal.records,
        bytes: s.wal.bytes,
        pages: s.wal.fpi,
      }),
    ]);
  if (s.triggers.length) {
    const time = s.triggers.reduce((sum, trigger) => sum + (trigger.time ?? 0), 0);
    const each = s.triggers.map(
      ({ name, calls }) => `${name}${calls !== null ? ` × ${count(calls)}` : ""}`,
    );
    out.push([t("explain.words.triggers"), `${ms(time)} (${each.join(", ")})`]);
  }
  if (s.jit) {
    const compiled = t("explain.words.functions", { count: s.jit.functions ?? 0 });
    out.push(["JIT", s.jit.time !== null ? `${compiled} · ${ms(s.jit.time)}` : compiled]);
  }
  if (s.serialization)
    out.push([
      t("explain.words.serialization"),
      `${s.serialization.time !== null ? ms(s.serialization.time) : "?"} · ${count(s.serialization.bytes ?? 0)} kB`,
    ]);
  if (s.memory) out.push([t("explain.words.plannerMemory"), `${count(s.memory.used ?? 0)} kB`]);
  const settings = Object.entries(s.settings);
  if (settings.length)
    out.push([t("explain.words.settings"), settings.map(([k, v]) => `${k} = ${v}`).join(", ")]);
  return out;
}

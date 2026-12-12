/**
 * The counter API every part of Eris counts through (ADR 0665): `countMetric(ctx, name)` and
 * `timeMetric(ctx, name, ms)`, at the local day of `ctx.wall()`. One tally per desk, read from the
 * shell storage on first use and written back a second after a change; what is counted before it
 * is read is added to it. With `desk.eris.metrics` off nothing is counted, and what was counted
 * stays. Nothing leaves this computer.
 */
import type { CountName, TimeName } from "./names";
import { localDay, METRICS_KEY, Tally } from "./tally";

/** The switch: on unless set to false. */
export const METRICS_SETTING = "desk.eris.metrics";
/** How long after a change the tally is written. */
const SAVE_MS = 1000;

/** The runtime's settings, as far as counting reads them. */
export interface MetricsSettings {
  get(key: string): unknown;
}

/** The shell storage, as the shell bridge has it. */
export interface MetricsStorage {
  get(key: string): Promise<unknown>;
  set(key: string, value: unknown): Promise<void>;
}

export interface MetricsCtx {
  bridge: { storage: MetricsStorage };
  runtime: { settings: MetricsSettings };
  wall(): number;
}

type Change = (tally: Tally) => void;

interface Kept {
  tally?: Tally;
  loading?: Promise<Tally>;
  /** What was counted before the tally was read. */
  waiting: Change[];
  timer?: ReturnType<typeof setTimeout>;
  listeners: Set<() => void>;
}

/** One tally per desk: its shell storage. */
const desks = new WeakMap<object, Kept>();

const keptOf = (ctx: MetricsCtx): Kept => {
  const key = ctx.bridge.storage;
  let kept = desks.get(key);
  if (!kept) {
    kept = { waiting: [], listeners: new Set() };
    desks.set(key, kept);
  }
  return kept;
};

export const countingOn = (settings: MetricsSettings): boolean =>
  settings.get(METRICS_SETTING) !== false;

/** The desk's tally, read once from the shell storage. */
export function loadMetrics(ctx: MetricsCtx): Promise<Tally> {
  const kept = keptOf(ctx);
  if (kept.tally) return Promise.resolve(kept.tally);
  kept.loading ??= ctx.bridge.storage
    .get(METRICS_KEY)
    .catch(() => undefined)
    .then((value) => {
      const tally = kept.tally ?? new Tally(value);
      tally.prune(ctx.wall());
      kept.tally = tally;
      const waiting = kept.waiting.splice(0);
      for (const change of waiting) change(tally);
      if (waiting.length) changed(ctx, kept);
      return tally;
    });
  return kept.loading;
}

function changed(ctx: MetricsCtx, kept: Kept): void {
  clearTimeout(kept.timer);
  kept.timer = setTimeout(() => void saveMetrics(ctx), SAVE_MS);
  for (const listener of kept.listeners) listener();
}

/** Whether this desk can count: a desk without the shell storage (a test's) counts nothing. */
const counts = (ctx: Partial<MetricsCtx>): ctx is MetricsCtx =>
  typeof ctx.wall === "function" &&
  typeof ctx.bridge?.storage?.get === "function" &&
  typeof ctx.runtime?.settings?.get === "function";

function apply(ctx: MetricsCtx, change: Change): void {
  if (!counts(ctx) || !countingOn(ctx.runtime.settings)) return;
  const kept = keptOf(ctx);
  if (kept.tally) {
    change(kept.tally);
    changed(ctx, kept);
    return;
  }
  kept.waiting.push(change);
  void loadMetrics(ctx);
}

/** `n` more of `name` today. */
export function countMetric(ctx: MetricsCtx, name: CountName, n = 1): void {
  if (!counts(ctx)) return;
  const day = localDay(ctx.wall());
  apply(ctx, (tally) => tally.count(name, day, n));
}

/** One time of `name`, in ms, today. */
export function timeMetric(ctx: MetricsCtx, name: TimeName, ms: number): void {
  if (!counts(ctx)) return;
  const day = localDay(ctx.wall());
  apply(ctx, (tally) => tally.time(name, day, ms));
}

/** Write the tally now, when it was read. */
export async function saveMetrics(ctx: MetricsCtx): Promise<void> {
  const kept = keptOf(ctx);
  clearTimeout(kept.timer);
  kept.timer = undefined;
  if (kept.tally) await ctx.bridge.storage.set(METRICS_KEY, kept.tally.toJSON()).catch(() => {});
}

/** Forget every count, and write that. */
export async function eraseMetrics(ctx: MetricsCtx): Promise<void> {
  const tally = await loadMetrics(ctx);
  tally.clear();
  const kept = keptOf(ctx);
  for (const listener of kept.listeners) listener();
  await saveMetrics(ctx);
}

/** Hear every change to the desk's tally; answers what stops it. */
export function onMetrics(ctx: MetricsCtx, listener: () => void): () => void {
  const kept = keptOf(ctx);
  kept.listeners.add(listener);
  return () => kept.listeners.delete(listener);
}

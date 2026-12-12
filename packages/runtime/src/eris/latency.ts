/**
 * The times from the person's last word to her first sound (ADR 0611), kept on this computer in the
 * desk's store: the last 20 spoken turns, the ack's and the answer's apart, each marked when a
 * voice could only say when it was handed the line. Settings › Eris voice shows the last run and
 * the median of each. Nothing leaves the computer.
 */
import type { Measured } from "./talk-types";

/** The store key of the runs. */
export const LATENCY_KEY = "eris.latency";
/** How many runs are kept. */
export const KEPT = 20;

/** One turn's times, and when it was (ms since the epoch). */
export interface LatencyRun extends Measured {
  at: number;
}

export interface LatencySummary {
  last?: LatencyRun;
  /** Medians over the kept runs, in ms; undefined where no run had one. */
  ack?: number;
  answer?: number;
  runs: number;
}

type Store = {
  get<T>(key: string): Promise<T | undefined>;
  set(key: string, value: unknown): Promise<void>;
};

const isRun = (value: unknown): value is LatencyRun => {
  const run = value as Partial<LatencyRun> | null;
  return (
    typeof run?.at === "number" &&
    (run.ack === undefined || typeof run.ack === "number") &&
    (run.answer === undefined || typeof run.answer === "number")
  );
};

/** The runs a stored value holds, oldest first; nothing for a value that is not runs. */
export function runsOf(value: unknown): LatencyRun[] {
  return Array.isArray(value) ? value.filter(isRun).slice(-KEPT) : [];
}

const median = (values: number[]): number | undefined => {
  if (!values.length) return undefined;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return Math.round(
    sorted.length % 2 ? (sorted[mid] ?? 0) : ((sorted[mid - 1] ?? 0) + (sorted[mid] ?? 0)) / 2,
  );
};

export function summaryOf(runs: readonly LatencyRun[]): LatencySummary {
  const of = (key: "ack" | "answer") =>
    median(runs.flatMap((run) => (run[key] === undefined ? [] : [run[key]])));
  return { last: runs.at(-1), ack: of("ack"), answer: of("answer"), runs: runs.length };
}

export type LatencyLog = ReturnType<typeof latencyLog>;

/** The page's log, once Eris keeps it in the desk's store: the settings window reads it there. */
let shared: LatencyLog | undefined;

/** The runs kept on this computer; none before Eris opened her log. */
export const latencyRuns = (): Promise<LatencyRun[]> => shared?.runs() ?? Promise.resolve([]);

/** Eris's log in `store`, which the settings window reads too. */
export function keepLatency(store: Store, now?: () => number): LatencyLog {
  shared = latencyLog(store, now);
  return shared;
}

/** The runs in `store`: `add` keeps one more (and drops the oldest past 20). */
export function latencyLog(store: Store, now: () => number = Date.now) {
  let writing: Promise<void> = Promise.resolve();
  const runs = async () => runsOf(await store.get<unknown>(LATENCY_KEY).catch(() => undefined));
  return {
    runs,
    add(run: Measured): Promise<void> {
      const kept: LatencyRun = { at: now(), approximate: run.approximate };
      if (run.ack !== undefined) kept.ack = Math.round(run.ack);
      if (run.answer !== undefined) kept.answer = Math.round(run.answer);
      // One write at a time, so two quick turns both stay.
      writing = writing
        .then(async () => store.set(LATENCY_KEY, [...(await runs()), kept].slice(-KEPT)))
        .catch(() => {});
      return writing;
    },
  };
}

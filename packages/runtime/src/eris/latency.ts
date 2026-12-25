/**
 * The times from the person's last word to her first sound (ADR 0611), kept on this computer in the
 * desk's store: the last 20 spoken turns, the ack's and the answer's apart, each marked when a
 * voice could only say when it was handed the line, and where each turn's time went (`Segment`).
 * Settings › Eris voice shows the last run and the median of each. Nothing leaves the computer.
 */
import { finalsOf } from "./final-words";
import type { Measured, Stage } from "./talk-types";

/** The store key of the runs. */
export const LATENCY_KEY = "eris.latency";
/** How many runs are kept. */
export const KEPT = 20;

/** One turn's times, and when it was (ms since the epoch). */
export interface LatencyRun extends Measured {
  at: number;
}

/**
 * The parts of a turn's time to her answer's first sound, in order: the pause that ended the line,
 * the wait for its final words, the desk's own commands tried on it, the brain's first words, the
 * wait for a whole first sentence, and her voice making it sound.
 */
export const SEGMENTS = ["pause", "words", "commands", "brain", "sentence", "voice"] as const;
export type Segment = (typeof SEGMENTS)[number];

/** Each part runs from one stage to the next; `start` is the last word, 0. */
const SPANS: Record<Segment, readonly [Stage | "start", Stage | "answer"]> = {
  pause: ["start", "ended"],
  words: ["ended", "heard"],
  commands: ["heard", "asked"],
  brain: ["asked", "first"],
  sentence: ["first", "handed"],
  voice: ["handed", "answer"],
};

const STAGES: readonly Stage[] = ["ended", "heard", "asked", "first", "handed"];

/** How long each part of `run` took, in ms; a part with a stage the run never passed is left out. */
export function segmentsOf(run: Measured): Partial<Record<Segment, number>> {
  const at = (stage: Stage | "start" | "answer") =>
    stage === "start" ? 0 : stage === "answer" ? run.answer : run.stages?.[stage];
  const parts: Partial<Record<Segment, number>> = {};
  for (const segment of SEGMENTS) {
    const [from, to] = SPANS[segment];
    const start = at(from);
    const end = at(to);
    if (start !== undefined && end !== undefined) parts[segment] = Math.max(0, end - start);
  }
  return parts;
}

export interface LatencySummary {
  last?: LatencyRun;
  /** Medians over the kept runs, in ms; undefined where no run had one. */
  ack?: number;
  answer?: number;
  /** The median of each part over the runs that had it. */
  segments: Partial<Record<Segment, number>>;
  runs: number;
  /** The runs whose final words came after the line closed, and how many changed it (ADR 0878). */
  finals: { lines: number; changed: number };
}

type Store = {
  get<T>(key: string): Promise<T | undefined>;
  set(key: string, value: unknown): Promise<void>;
};

const isStages = (value: unknown): boolean =>
  value === undefined ||
  (typeof value === "object" &&
    value !== null &&
    Object.values(value).every((ms) => typeof ms === "number"));

const isRun = (value: unknown): value is LatencyRun => {
  const run = value as Partial<LatencyRun> | null;
  return (
    typeof run?.at === "number" &&
    (run.ack === undefined || typeof run.ack === "number") &&
    (run.answer === undefined || typeof run.answer === "number") &&
    (run.final === undefined || run.final === "same" || run.final === "changed") &&
    isStages(run.stages)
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
  const parts = runs.map(segmentsOf);
  const segments: Partial<Record<Segment, number>> = {};
  for (const segment of SEGMENTS) {
    const ms = median(
      parts.flatMap((part) => (part[segment] === undefined ? [] : [part[segment]])),
    );
    if (ms !== undefined) segments[segment] = ms;
  }
  return {
    last: runs.at(-1),
    ack: of("ack"),
    answer: of("answer"),
    segments,
    runs: runs.length,
    finals: finalsOf(runs),
  };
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
      if (run.final) kept.final = run.final;
      const stages = STAGES.filter((stage) => Number.isFinite(run.stages?.[stage]));
      if (stages.length)
        kept.stages = Object.fromEntries(
          stages.map((stage) => [stage, Math.round(run.stages?.[stage] ?? 0)]),
        );
      // One write at a time, so two quick turns both stay.
      writing = writing
        .then(async () => store.set(LATENCY_KEY, [...(await runs()), kept].slice(-KEPT)))
        .catch(() => {});
      return writing;
    },
  };
}

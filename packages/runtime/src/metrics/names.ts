/**
 * What the desk counts about how Eris works (ADR 0666), and the targets it holds her to. The names
 * and targets are one file, `targets.json`, which `scripts/eval-eris.mjs` reads too, so a by-hand
 * run on a real brain writes the same numbers; the lists here are its types, and a test keeps the
 * two the same.
 */
import targets from "./targets.json";

/** Things that happen, counted per local day. */
export const COUNTS = [
  // Her name: heard, a call she missed (the person says so), a wake with no words after it.
  "wake.heard",
  "wake.missed",
  "wake.false",
  // A request's end: done, failed, stopped by the person; undone afterwards (JV-19).
  "request.done",
  "request.failed",
  "request.stopped",
  "request.undone",
  // What she says first (her feed): told, taken (yes), dismissed (no), its kind quieted (JV-04b).
  "feed.said",
  "feed.taken",
  "feed.dismissed",
  "feed.quieted",
  // The person saying she spoke at a bad moment (JV-11b).
  "timing.note",
  // An approval answered in words, or by its number (JV-17).
  "approval.words",
  "approval.number",
  // A final check after a request (JV-26), and one that found a gap.
  "check.done",
  "check.gap",
] as const;

/** Times in milliseconds, kept as buckets per local day. */
export const TIMES = [
  // From the end of the person's line to her first sound (JV-02b).
  "first-sound",
  "first-action",
  "request-elapsed",
] as const;

export type CountName = (typeof COUNTS)[number];
export type TimeName = (typeof TIMES)[number];

/** A share of two sums of counts. */
interface Share {
  kind: "share";
  of: CountName[];
  over: CountName[];
}
/** A sum of counts per day (or week) of the days that counted any of `days` (any count when absent). */
interface Rate {
  kind: "perDay" | "perWeek";
  of: CountName[];
  days?: CountName[];
}
/** A percentile of a time. */
interface Percentile {
  kind: "percentile";
  time: TimeName;
  p: number;
}

export type MeasureId =
  | "missedCalls"
  | "falseWakes"
  | "firstSoundP50"
  | "firstSoundP90"
  | "requestsDone"
  | "requestsUndone"
  | "itemsTaken"
  | "itemsDismissed"
  | "timingNotes"
  | "approvalsInWords"
  | "checksWithGap";

/** A measure and its target: at most `most`, or at least `least`. */
export type Measure = { id: MeasureId; most?: number; least?: number } & (
  | Share
  | Rate
  | Percentile
);

export const MEASURES = targets.measures as Measure[];

const COUNT_SET: ReadonlySet<string> = new Set(COUNTS);
const TIME_SET: ReadonlySet<string> = new Set(TIMES);
export const isCount = (name: string): name is CountName => COUNT_SET.has(name);
export const isTime = (name: string): name is TimeName => TIME_SET.has(name);

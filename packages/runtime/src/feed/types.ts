/**
 * What Eris's feed holds (ADR 0625): one item per thing that may matter now, from the calendar, the
 * mail, the computer itself, the notices Usage, Traffic and Fleet already raise, the person's
 * pace (ADR 0627) and their habits (ADR 0628). Each item is
 * one sentence in the person's language, with at most one next step she offers to take.
 */

/**
 * Where an item came from. Each source has its own switch in Settings › Eris voice, except her
 * promises (ADR 0650): told elsewhere and kept here only so what was missed lists them.
 */
export type FeedSource =
  | "calendar"
  | "mail"
  | "system"
  | "usage"
  | "traffic"
  | "fleet"
  | "pace"
  | "habits"
  | "promise";

/** The sources with a switch. */
export type SwitchSource = Exclude<FeedSource, "promise">;

export const FEED_SOURCES: readonly SwitchSource[] = [
  "calendar",
  "mail",
  "system",
  "usage",
  "traffic",
  "fleet",
  "pace",
  "habits",
];

/**
 * How much it matters: `urgent` and `high` are what waits on the person (do-not-disturb's error and
 * warning), `normal` is news (info).
 */
export type Importance = "urgent" | "high" | "normal";

/** The one next step she offers: what she asks, and what a yes does. */
export interface FeedStep {
  /** The question that ends her line ("자료 열까요?"). */
  ask: string;
  /** An https link to open (a meeting's). */
  open?: string;
  /** A desk command to run, with its arguments. */
  command?: string;
  args?: unknown;
  /** A notice to act on as a click on it would: its source opens. */
  notice?: string;
}

export interface FeedItem {
  /** One key per thing: a repeat merges into the item with its key. */
  key: string;
  source: FeedSource;
  importance: Importance;
  /** Its kind within the source (battery, disk, stretch, night…), for quieting (ADR 0629). */
  kind?: string;
  /** One sentence. */
  line: string;
  /**
   * The sentence said aloud where private content may not be (on speakers, ADR 0629): no names,
   * subjects or titles. Absent when `line` holds nothing private.
   */
  aloud?: string;
  step?: FeedStep;
  /** When it came or last changed, on the wall clock (ms since the epoch). */
  at: number;
  /** When it stops mattering (a meeting's start, say); absent: a day after it came. */
  until?: number;
}

/** A day, the longest an item without its own end is kept or kept quiet. */
export const DAY_MS = 24 * 60 * 60 * 1000;

const RANK: Record<Importance, number> = { urgent: 3, high: 2, normal: 1 };

/** Whether `a` matters more than `b`. */
export const above = (a: Importance, b: Importance): boolean => RANK[a] > RANK[b];

/** Items in the order she would say them: the most important first, then the newest. */
export const byWeight = (a: FeedItem, b: FeedItem): number =>
  RANK[b.importance] - RANK[a.importance] || b.at - a.at;

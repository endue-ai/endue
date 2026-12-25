/**
 * What Eris promised (ADR 0650): one thing she says once, at a time or when something happens.
 * A timer counts down on her HUD; a reminder waits for its time or its event. Each is kept on this
 * computer, in the desk's shell storage, so it survives a restart.
 */
import type { Language } from "@endue-ai/bridge";

/**
 * What a promise may wait for instead of a time: a meeting ends, the person comes back, a run
 * ends, a file appears.
 */
export type PledgeEvent = "meeting-end" | "back" | "run-end" | "file";

export const PLEDGE_EVENTS: readonly PledgeEvent[] = ["meeting-end", "back", "run-end", "file"];

/** A timer counts down on her HUD; a reminder only says its line. */
export type PledgeKind = "timer" | "reminder";

export interface Pledge {
  id: string;
  kind: PledgeKind;
  /** What it is about, in a few words of the person's ("빨래 꺼내기"); "" for a bare timer. */
  about: string;
  /** The line she says when it is due, when whoever made it wrote one (the brain does). */
  say?: string;
  /** The language it was made in, the one she says it in. */
  lang: Language;
  /** When it was made (ms since the epoch). */
  made: number;
  /** When it is due (ms since the epoch); absent while it waits for its event. */
  at?: number;
  /** A timer's length (ms), for its name ("5분 타이머"). */
  length?: number;
  /** Its own name, where it is no "timer" to the person ("김치찌개 도착", ADR 0954). */
  name?: string;
  /** She tells of it this long before its time (ms), and it counts on to the time without a word. */
  before?: number;
  /** What she says instead of `say` once its time itself is over: the computer slept through it. */
  over?: string;
  /** The event it waits for. */
  on?: PledgeEvent;
  /** Words a run's title, agent or project must hold (run-end), or a file's name (file). */
  match?: string;
  /** The folder or file a file event watches, an absolute path. */
  path?: string;
  /** The runs going on when a run-end promise was made, by id. */
  runs?: string[];
  /** The person asked for an OS reminder too. */
  todo?: boolean;
  /** `told` once she said it: kept a while, so "10분 미뤄" can bring it back. */
  state: "waiting" | "told";
  told?: number;
}

/** What a caller gives to make one; the book fills in the rest. */
export type PledgeInput = Omit<Pledge, "id" | "state" | "told" | "made"> & { made?: number };

export const MINUTE = 60_000;
export const HOUR = 60 * MINUTE;
/** How long a told promise is kept for a "10분 미뤄". */
export const TOLD_MS = 10 * MINUTE;
/** The most promises kept, and the most timers running. */
export const MAX_PLEDGES = 50;
export const MAX_TIMERS = 10;
/** The longest a timer runs, and the furthest a promise may be put. */
export const MAX_TIMER_MS = 24 * HOUR;
export const MAX_AHEAD_MS = 366 * 24 * HOUR;

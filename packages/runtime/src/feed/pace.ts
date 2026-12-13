/**
 * The person's pace (ADR 0627), from input only: a stretch is the time since the last break (five
 * minutes without input), told at its set length and again after each further one; the night runs
 * from the night hour until 05:00 and is told once a night while the person is active. Pure: the
 * source feeds it times (`pace-source.ts`), and it keeps nothing but times.
 */
import { dayOf } from "../eris/manner";

const MINUTE = 60_000;
/** Without input this long is a break. */
export const BREAK_MS = 5 * MINUTE;
/** The night ends at 05:00. */
export const NIGHT_END = 5 * 60;

/** The stretch's length and the night hour, in minutes (the latter after midnight). */
export interface PaceRules {
  stretch: number;
  night: number;
}

export type Nudge = "stretch" | "night";

interface Kept {
  since?: number;
  last?: number;
  told?: number;
  night?: string;
}

const time = (value: unknown): number | undefined =>
  typeof value === "number" && Number.isFinite(value) ? value : undefined;

export class Pace {
  private since: number | undefined;
  private last: number | undefined;
  /** How many stretch lengths of this stretch were told. */
  private told = 0;
  /** The night last told, by the day it began. */
  private night: string | undefined;

  constructor(kept?: unknown) {
    const k = (kept && typeof kept === "object" ? kept : {}) as Kept;
    this.since = time(k.since);
    this.last = time(k.last);
    this.told = time(k.told) ?? 0;
    this.night = typeof k.night === "string" ? k.night : undefined;
  }

  /** The person gave input at `now`. */
  input(now: number): void {
    if (this.last === undefined || this.since === undefined || now - this.last >= BREAK_MS) {
      this.since = now;
      this.told = 0;
    }
    this.last = Math.max(this.last ?? now, now);
  }

  /** Whether the person is at it: input within a break's length. */
  active(now: number): boolean {
    return this.last !== undefined && now - this.last < BREAK_MS;
  }

  /** How long the stretch has run, in whole minutes; 0 while on a break. */
  stretchOf(now: number): number {
    return this.active(now) && this.since !== undefined
      ? Math.round((now - this.since) / MINUTE)
      : 0;
  }

  /** What is due at `now`, marked told. */
  due(now: number, rules: PaceRules): Nudge[] {
    const out: Nudge[] = [];
    if (!this.active(now) || this.since === undefined) return out;
    if (rules.stretch > 0) {
      const lengths = Math.floor((now - this.since) / (rules.stretch * MINUTE));
      if (lengths > this.told) {
        this.told = lengths;
        out.push("stretch");
      }
    }
    const d = new Date(now);
    const minutes = d.getHours() * 60 + d.getMinutes();
    const late =
      rules.night >= NIGHT_END
        ? minutes >= rules.night || minutes < NIGHT_END
        : minutes >= rules.night && minutes < NIGHT_END;
    const night = dayOf(now - NIGHT_END * MINUTE);
    if (late && this.night !== night) {
      this.night = night;
      out.push("night");
    }
    return out;
  }

  toJSON(): Kept {
    return {
      ...(this.since !== undefined ? { since: this.since } : {}),
      ...(this.last !== undefined ? { last: this.last } : {}),
      told: this.told,
      ...(this.night !== undefined ? { night: this.night } : {}),
    };
  }
}

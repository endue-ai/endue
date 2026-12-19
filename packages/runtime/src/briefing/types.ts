/**
 * The shapes of Eris's briefing (ADR 0626): what is gathered on the computer (`Facts`), and what
 * she says and shows of it (`Briefing`). The morning one opens the day, the evening one closes it.
 */
import type { EventItem, Language, MessageItem } from "@endue-ai/bridge";
import type { Waiting } from "../eris/waiting";

export type BriefingKind = "morning" | "evening";

/**
 * The parts, each behind its switch: the weather, the schedule (today's; in the evening, what was
 * held and tomorrow's first), the runs that ended (overnight; in the evening, today), important
 * unread mail, what waits on the person, and in the evening what runs tonight.
 */
export const PARTS = ["weather", "schedule", "overnight", "mail", "waiting", "tonight"] as const;
export type Part = (typeof PARTS)[number];

/** The sky in a word. */
export type Sky = "clear" | "partly" | "cloudy" | "rain" | "snow" | "fog" | "storm";

/** A forecast for the briefing's window: `now` only for the morning's. Degrees Celsius. */
export interface Forecast {
  place: string;
  now?: number;
  high: number;
  low: number;
  sky: Sky;
}

/** The weather part: a forecast, no network, or no place set yet. */
export type Weather = Forecast | "offline" | "unset";

/** A run that ended: a run of the desk's index or of a routine. */
export interface Ended {
  name: string;
  state: "done" | "failed";
  at: number;
}

/** A routine due later: its name and when. */
export interface Upcoming {
  name: string;
  at: number;
}

/** What the briefing is made of, gathered on the computer. */
export interface Facts {
  kind: BriefingKind;
  now: number;
  lang: Language;
  /** The profile's greeting when it was not given yet today; "" for none. */
  greeting: string;
  weather?: Weather;
  /** Morning: today's events. Evening: today's and tomorrow's. */
  events: EventItem[];
  /** Important unread mail, newest first. */
  mail: MessageItem[];
  /** Runs that ended in the briefing's window: work, never one command an agent called. */
  ended: Ended[];
  /** More runs ended than were read: `ended` holds the newest, and its count is a floor. */
  endedMore?: boolean;
  waiting: Waiting[];
  /** Evening: routines due before the next morning. */
  tonight: Upcoming[];
  /** Evening: what is still running. */
  running: string[];
  /** Parts left out: a question to the person or the weather did not answer in time. */
  late?: Part[];
}

/** A row of the card: the part, its label, its sentence and up to three entries. */
export interface Row {
  part: Part;
  label: string;
  line: string;
  entries: string[];
}

export interface Briefing {
  kind: BriefingKind;
  title: string;
  /** What she says, in at most six sentences. */
  sentences: string[];
  speech: string;
  /** The speech with no event title or sender in it, said on speakers (ADR 0629). */
  quiet: string;
  rows: Row[];
}

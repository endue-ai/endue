/**
 * The feed's settings (ADR 0625), all the desk's own and the person's alone: a switch per source,
 * how many lines Eris says first a day, how long before a meeting she tells it, whose mail is
 * important, and the pace's stretch and night hour (ADR 0627; the pace is off by default).
 * Settings › Eris voice shows them (`settings-ui/eris-feed.ts`); the core's defaults declare them
 * (`core/defaults.ts`).
 */
import type { Settings } from "../settings";
import type { FeedSource } from "./types";

/** The shell storage key the feed is kept under. */
export const FEED_KEY = "eris-feed";

/** `desk.eris.feed.<source>`: on unless set to false. */
export const sourceKey = (source: FeedSource): string => `desk.eris.feed.${source}`;
export const DAILY_LIMIT = "desk.eris.feed.daily-limit";
export const MEETING_LEAD = "desk.eris.feed.meeting-lead";
export const VIP = "desk.eris.feed.vip";
export const PACE_STRETCH = "desk.eris.feed.pace-stretch";
export const PACE_NIGHT = "desk.eris.feed.pace-night";
/** Sources that are off until the person turns them on. */
const OFF_BY_DEFAULT: ReadonlySet<FeedSource> = new Set(["pace"]);

export const DEFAULT_LIMIT = 8;
export const DEFAULT_LEAD = 10;
/** The limits Settings offers; 0 never speaks first. */
export const LIMIT_CHOICES = [0, 3, 8, 15, 30] as const;
/** The meeting leads Settings offers, in minutes. */
export const LEAD_CHOICES = [5, 10, 15, 30] as const;
export const DEFAULT_STRETCH = 90;
export const DEFAULT_NIGHT = "23:00";
/** The stretches Settings offers, in minutes, and the night hours. */
export const STRETCH_CHOICES = [45, 60, 90, 120] as const;
export const NIGHT_CHOICES = ["21:00", "22:00", "23:00", "00:00", "01:00"] as const;

type Read = Pick<Settings, "get">;

const whole = (value: unknown, fallback: number, max: number): number =>
  typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= max
    ? value
    : fallback;

export const sourceOn = (settings: Read, source: FeedSource): boolean => {
  const value = settings.get<unknown>(sourceKey(source));
  return OFF_BY_DEFAULT.has(source) ? value === true : value !== false;
};

export const paceStretch = (settings: Read): number =>
  Math.max(15, whole(settings.get<unknown>(PACE_STRETCH), DEFAULT_STRETCH, 480));

const HH_MM = /^([01][0-9]|2[0-3]):([0-5][0-9])$/;

/** The night hour as minutes after midnight; DEFAULT_NIGHT's when the setting is not one. */
export const paceNight = (settings: Read): number => {
  const value = settings.get<unknown>(PACE_NIGHT);
  const match = (typeof value === "string" && HH_MM.exec(value)) || HH_MM.exec(DEFAULT_NIGHT);
  return match ? Number(match[1]) * 60 + Number(match[2]) : 0;
};

export const dailyLimit = (settings: Read): number =>
  whole(settings.get<unknown>(DAILY_LIMIT), DEFAULT_LIMIT, 50);

export const meetingLead = (settings: Read): number =>
  Math.max(1, whole(settings.get<unknown>(MEETING_LEAD), DEFAULT_LEAD, 120));

export const vipOf = (settings: Read): string[] => {
  const value = settings.get<unknown>(VIP);
  return Array.isArray(value) ? value.filter((v): v is string => typeof v === "string") : [];
};

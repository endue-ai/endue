/**
 * The briefing's settings (ADR 0626), the desk's own and the person's alone: a switch and a time for
 * the morning briefing and the evening wrap-up, a switch per part, the weather source and the
 * place. The core's defaults declare them (`BRIEFING_SETTINGS`, spread into `core/defaults.ts`);
 * Settings › Eris voice › Briefing shows them (`settings-ui/eris-briefing.ts`).
 */
import type { SettingContribution } from "@endue-ai/bridge";
import type { Settings } from "../settings";
import { type BriefingKind, PARTS, type Part } from "./types";

/** The shell storage key the briefing keeps what it gave and the last forecast under. */
export const BRIEFING_KEY = "eris-briefing";

export const kindKey = (kind: BriefingKind): string => `desk.eris.briefing.${kind}`;
export const timeKey = (kind: BriefingKind): string => `desk.eris.briefing.${kind}-at`;
export const partKey = (part: Part): string => `desk.eris.briefing.${part}`;
export const WEATHER_SOURCE = "desk.eris.briefing.weather-source";
export const PLACE = "desk.eris.briefing.place";
export const PLACE_AUTO = "desk.eris.briefing.place-auto";

/** The weather sources there are; another is an adapter beside `weather.ts`. */
export const WEATHER_SOURCES = ["met-norway"] as const;
export type WeatherSource = (typeof WEATHER_SOURCES)[number];

export const DEFAULT_TIME: Record<BriefingKind, string> = { morning: "07:00", evening: "18:00" };
const TIME = /^([01][0-9]|2[0-3]):([0-5][0-9])$/;

/** A place the weather is for: its name and coordinates. */
export interface Place {
  name: string;
  lat: number;
  lon: number;
}

const PART_WORDS: Record<Part, string> = {
  weather: "the weather for the place set (desk.eris.briefing.place)",
  schedule: "today's events; in the evening, what was held and tomorrow's first",
  overnight: "the runs that ended overnight; in the evening, those that ended today",
  mail: "important unread mail",
  waiting: "what waits on you",
  tonight: "in the evening, the routines due tonight and the runs still going",
};

export const BRIEFING_SETTINGS: Record<string, SettingContribution> = {
  [kindKey("morning")]: {
    kind: "boolean",
    default: true,
    description:
      "Eris gives a short briefing at the first show of a day after desk.eris.briefing.morning-at (ADR 0626): the weather, today's schedule, what ended overnight, important mail and what waits.",
  },
  [timeKey("morning")]: {
    kind: "string",
    default: DEFAULT_TIME.morning,
    pattern: TIME.source,
    description: "From when the morning briefing is due, HH:MM in 24 hours (ADR 0626).",
  },
  [kindKey("evening")]: {
    kind: "boolean",
    default: true,
    description:
      "Eris wraps up the day after desk.eris.briefing.evening-at (ADR 0626): what was done, what is left and what runs tonight.",
  },
  [timeKey("evening")]: {
    kind: "string",
    default: DEFAULT_TIME.evening,
    pattern: TIME.source,
    description: "From when the evening wrap-up is due, HH:MM in 24 hours (ADR 0626).",
  },
  ...Object.fromEntries(
    PARTS.map((part) => [
      partKey(part),
      {
        kind: "boolean",
        default: true,
        description: `Whether Eris's briefing tells ${PART_WORDS[part]} (ADR 0626).`,
      } satisfies SettingContribution,
    ]),
  ),
  [WEATHER_SOURCE]: {
    kind: "string",
    default: "met-norway",
    choices: [...WEATHER_SOURCES],
    description:
      "Where the briefing's weather comes from (ADR 0626): met-norway is MET Norway's Locationforecast, asked with the place's coordinates at two decimals.",
  },
  [PLACE]: {
    kind: "object",
    default: {},
    description:
      "The place the briefing's weather is for: { name, lat, lon }. Settings › Eris voice › Briefing finds it by name. Empty: desk.eris.briefing.place-auto finds one (ADR 0903).",
  },
  [PLACE_AUTO]: {
    kind: "boolean",
    default: true,
    description:
      "With no place set, Eris finds where this computer is (ADR 0903): the city its network address is in, asked of GeoJS, else the city its time zone names. Off: no weather until a place is set, and nothing goes to the network for it.",
  },
};

/** The keys Settings › Eris voice draws itself, so General leaves them out. */
export const BRIEFING_DRAWN: readonly string[] = Object.keys(BRIEFING_SETTINGS).filter(
  (key) => key !== PLACE,
);

type Read = Pick<Settings, "get">;

/** "HH:MM" as minutes after midnight, or undefined. */
export function minutesOf(time: unknown): number | undefined {
  const match = typeof time === "string" ? TIME.exec(time) : null;
  return match ? Number(match[1]) * 60 + Number(match[2]) : undefined;
}

export const kindOn = (settings: Read, kind: BriefingKind): boolean =>
  settings.get<unknown>(kindKey(kind)) !== false;

/** When a kind is due from, in minutes after midnight. */
export const timeOf = (settings: Read, kind: BriefingKind): number =>
  minutesOf(settings.get<unknown>(timeKey(kind))) ?? (minutesOf(DEFAULT_TIME[kind]) as number);

export const partOn = (settings: Read, part: Part): boolean =>
  settings.get<unknown>(partKey(part)) !== false;

export const sourceOf = (settings: Read): WeatherSource => {
  const value = settings.get<unknown>(WEATHER_SOURCE);
  return WEATHER_SOURCES.find((s) => s === value) ?? "met-norway";
};

const coordinate = (value: unknown, max: number): value is number =>
  typeof value === "number" && Number.isFinite(value) && Math.abs(value) <= max;

/** Whether Eris finds the place herself while none is set. */
export const placeAuto = (settings: Read): boolean => settings.get<unknown>(PLACE_AUTO) !== false;

/** The place set, or undefined when none is. */
export function placeOf(settings: Read): Place | undefined {
  const value = settings.get<unknown>(PLACE);
  if (!value || typeof value !== "object") return undefined;
  const { name, lat, lon } = value as Record<string, unknown>;
  if (typeof name !== "string" || !coordinate(lat, 90) || !coordinate(lon, 180)) return undefined;
  return { name, lat, lon };
}

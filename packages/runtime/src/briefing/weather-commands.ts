/**
 * The weather when it is asked for (ADR 0903, ADR 1002). `desk.weather` is for agents: any day of the next
 * week, where the person is or in a place that goes by a name. `desk.weather.tell` is for the desk itself,
 * which reads a plain question without a model and knows the towns by their names (desk-spoken): it
 * answers what she says, with `{place}` left for the desk to fill in.
 */
import { LANGUAGES, type Language } from "@endue-ai/bridge";
import type { Commands } from "../commands";
import { briefingText } from "./copy";
import type { Forecasts } from "./forecasts";
import type { Here } from "./here";
import type { Place } from "./settings";
import { readForecast } from "./weather";
import { DAYS, type Day, dateAt, type Span, spansOf, WEEKDAYS, zoneBySun } from "./weather-days";
import { type DayTold, weatherSaid } from "./weather-said";

export const WEATHER = "desk.weather";
export const TELL_WEATHER = "desk.weather.tell";
/** Where the name of the place goes in what `desk.weather.tell` answers. */
const OPEN = "{place}";
/** With less than this left of today, its high and low say nothing: how it is now does. */
const LITTLE_MS = 3 * 60 * 60_000;

export interface WeatherCommandDeps {
  here(): Promise<Here | undefined>;
  /** The place that goes by a name; undefined when none does, or the network is not there. */
  find(name: string): Promise<Place | undefined>;
  forecast: Forecasts;
  now(): number;
  lang(): Language;
}

/** A town whose place the desk knows. */
interface At {
  lat: number;
  lon: number;
  zone: string;
}

interface Asked {
  day: Day;
  place?: string;
  at?: At;
  lang?: Language;
}

const oneOf = <T extends string>(all: readonly T[], value: unknown): T | undefined =>
  all.find((one) => one === value);

function read(args: unknown): Asked {
  const { day, place, at, lang } = (args ?? {}) as Record<string, unknown>;
  const name = typeof place === "string" ? place.trim() : "";
  const spoken = oneOf(LANGUAGES, lang);
  return {
    day: oneOf(DAYS, day) ?? "today",
    ...(name ? { place: name } : {}),
    ...(at ? { at: at as At } : {}),
    ...(spoken ? { lang: spoken } : {}),
  };
}

const where = (here: Here) => ({
  source: here.source,
  approximate: here.approximate,
  ...(here.country ? { country: here.country } : {}),
});

const DAY_ARG = { type: "string", enum: DAYS };

export function defineWeatherCommands(
  commands: Pick<Commands, "define">,
  deps: WeatherCommandDeps,
): () => void {
  /** What the forecast says of each of `spans` it reaches. */
  const told = async (place: Place, spans: readonly Span[], here: boolean): Promise<DayTold[]> => {
    const body = await deps.forecast(place, here);
    return spans.flatMap((span) => {
      const day = readForecast(body, span.from, span.to);
      // How it is at the midnight a later day begins with is not how it is now.
      if (day && span.ahead > 0) delete day.now;
      return day ? [{ span, ...day }] : [];
    });
  };

  const ask = async (args: unknown) => {
    const { day, place: name } = read(args);
    const here = name ? undefined : await deps.here();
    const place = name ? await deps.find(name) : here;
    if (!place)
      return name ? { day, weather: "unknown-place", place: name } : { day, weather: "unset" };
    const about = { place: place.name, ...(here ? where(here) : {}) };
    const zone = here ? here.timeZone : zoneBySun(place.lon);
    const days = await told(place, spansOf(day, deps.now(), zone), here !== undefined);
    const [first] = days;
    if (!first) return { day, weather: "offline", ...about };
    const said = ({ span, ...rest }: DayTold) => {
      const date = dateAt(span.from, zone);
      const weekday = WEEKDAYS[new Date(date).getUTCDay()];
      return { ...(span.ahead > 1 || days.length > 1 ? { date, weekday } : {}), ...rest };
    };
    const many = day === "week" || day === "weekend";
    return { day, ...(many ? { days: days.map(said) } : said(first)), ...about, unit: "celsius" };
  };

  const tell = async (args: unknown) => {
    const { day, at, lang = deps.lang() } = read(args);
    const here = at ? undefined : await deps.here();
    const place = at ? { name: OPEN, lat: at.lat, lon: at.lon } : here;
    if (!place) return { day, weather: "unset", said: briefingText(lang, "weather.which") };
    const now = deps.now();
    const zone = at ? at.zone : here?.timeZone;
    const spans = spansOf(day, now, zone);
    const [today] = spans;
    // Little is left of today: how it is now, and what comes.
    const late = day === "today" && today && today.to - now < LITTLE_MS;
    const all = late ? [...spans, ...spansOf("tomorrow", now, zone)] : spans;
    const days = await told(place, all, here !== undefined);
    const about = { day, ...(here ? { place: here.name } : {}) };
    if (days.length === 0) return { ...about, weather: "offline" };
    return { ...about, said: weatherSaid(lang, day, OPEN, days, zone) };
  };

  const offs = [
    commands.define(WEATHER, {
      title: () => briefingText(deps.lang(), "command.weather"),
      keywords: ["weather", "forecast", "날씨", "기온", "비", "눈"],
      owner: "desk",
      run: ask,
      agent: {
        description:
          "The weather from MET Norway, where the person is (desk.place.here finds that by itself) or in `place`, a town by its name. For today, the temperature now and the high and low for the rest of the day; for tomorrow, after-tomorrow or a weekday (the next one, today counts), its high and low; for weekend and week (the next 7 days), a list of days. sky is clear, partly, cloudy, rain, snow, fog or storm, worst first. weather: unset means no place could be found, unknown-place that none goes by that name, offline that the forecast did not come. Use it when the person asks about the weather.",
        args: {
          type: "object",
          properties: { day: DAY_ARG, place: { type: "string", minLength: 1, maxLength: 100 } },
          additionalProperties: false,
        },
        readOnly: true,
      },
    }),
    commands.define(TELL_WEATHER, {
      title: () => briefingText(deps.lang(), "command.weather"),
      owner: "desk",
      run: tell,
      argsSchema: {
        type: "object",
        properties: {
          day: DAY_ARG,
          lang: { type: "string", enum: LANGUAGES },
          at: {
            type: "object",
            properties: {
              lat: { type: "number", minimum: -90, maximum: 90 },
              lon: { type: "number", minimum: -180, maximum: 180 },
              zone: { type: "string" },
            },
            required: ["lat", "lon", "zone"],
            additionalProperties: false,
          },
        },
        required: ["lang"],
        additionalProperties: false,
      },
    }),
  ];
  return () => {
    for (const off of offs) off();
  };
}

/**
 * The briefing's weather (ADR 0626). MET Norway's Locationforecast 2.0 (compact; free, credit "MET
 * Norway", CC BY 4.0) is asked through the core's `net.fetch` with an identifying User-Agent, as its
 * terms ask, and the place at two decimals; the answer is kept until its `Expires`. A place is found
 * by name through OpenStreetMap's Nominatim, one request per search the person makes. Nothing is
 * asked while no place is set. Another source is another adapter here, chosen by
 * `desk.eris.briefing.weather-source`.
 */
import type { Language, NetFetchParams, NetFetchResult } from "@endue-ai/bridge";
import type { Place } from "./settings";
import type { Forecast, Sky, Weather } from "./types";

export const MET_HOST = "api.met.no";
export const PLACE_HOST = "nominatim.openstreetmap.org";
export const USER_AGENT = "endue-desk (+https://github.com/endue-ai/endue)";
/** How long an answer is kept when it names no expiry, and at least. */
const KEEP_MS = 30 * 60_000;
const MIN_KEEP_MS = 10 * 60_000;
const TIMEOUT_MS = 10_000;

export type NetFetch = (params: NetFetchParams) => Promise<NetFetchResult>;

/** A forecast as fetched, for the place `key`, until `expires`. */
export interface Kept {
  key: string;
  body: unknown;
  expires: number;
}

/** Two decimals: about a kilometre, enough for the weather and no closer. */
export const rounded = (n: number): number => Math.round(n * 100) / 100;

/** The sky of a MET Norway symbol code, its worst first. */
export function skyOf(symbol: string): Sky {
  const code = symbol.replace(/_(day|night|polartwilight)$/u, "");
  if (code.includes("thunder")) return "storm";
  if (code.includes("snow") || code.includes("sleet")) return "snow";
  if (code.includes("rain")) return "rain";
  if (code === "fog") return "fog";
  if (code === "cloudy") return "cloudy";
  if (code === "fair" || code === "partlycloudy") return "partly";
  return "clear";
}

const WORST: readonly Sky[] = ["storm", "snow", "rain", "fog", "cloudy", "partly", "clear"];

interface Entry {
  time: string;
  data?: {
    instant?: { details?: { air_temperature?: number } };
    next_6_hours?: { summary?: { symbol_code?: string } };
    next_1_hours?: { summary?: { symbol_code?: string } };
  };
}

/**
 * The window [from, to) of a compact forecast: the temperature at its start, its high and low, and
 * its worst sky over the next six hours of each entry. Undefined when it holds nothing readable.
 */
export function readForecast(
  body: unknown,
  from: number,
  to: number,
): Omit<Forecast, "place"> | undefined {
  const series = (body as { properties?: { timeseries?: unknown } } | null)?.properties?.timeseries;
  if (!Array.isArray(series)) return undefined;
  const inside = (series as Entry[]).filter((entry) => {
    const time = Date.parse(entry?.time);
    return Number.isFinite(time) && time >= from && time < to;
  });
  const temperatures = inside
    .map((entry) => entry.data?.instant?.details?.air_temperature)
    .filter((t): t is number => typeof t === "number" && Number.isFinite(t));
  if (temperatures.length === 0) return undefined;
  const skies = inside
    .map(
      (e) =>
        e.data?.next_6_hours?.summary?.symbol_code ?? e.data?.next_1_hours?.summary?.symbol_code,
    )
    .filter((s): s is string => typeof s === "string")
    .map(skyOf);
  const sky = WORST.find((s) => skies.includes(s)) ?? "clear";
  const whole = (n: number) => Math.round(n) || 0;
  return {
    now: whole(temperatures[0] as number),
    high: whole(Math.max(...temperatures)),
    low: whole(Math.min(...temperatures)),
    sky,
  };
}

const header = (headers: Record<string, string>, name: string) =>
  Object.entries(headers).find(([key]) => key.toLowerCase() === name)?.[1];

const json = (answer: NetFetchResult): unknown => {
  if (answer.status < 200 || answer.status >= 300) throw new Error(`HTTP ${answer.status}`);
  const text =
    answer.bodyEncoding === "base64"
      ? new TextDecoder().decode(Uint8Array.from(atob(answer.body), (c) => c.charCodeAt(0)))
      : answer.body;
  return JSON.parse(text);
};

/** The forecast for `place`: the kept one while it holds, else fetched. Throws without network. */
export async function fetchForecast(
  fetch: NetFetch,
  place: Place,
  kept: Kept | undefined,
  now: number,
): Promise<{ body: unknown; kept: Kept }> {
  const lat = rounded(place.lat);
  const lon = rounded(place.lon);
  const key = `${lat},${lon}`;
  if (kept && kept.key === key && now < kept.expires) return { body: kept.body, kept };
  const url = `https://${MET_HOST}/weatherapi/locationforecast/2.0/compact?lat=${lat}&lon=${lon}`;
  const answer = await fetch({
    url,
    method: "GET",
    headers: { "User-Agent": USER_AGENT, Accept: "application/json" },
    timeoutMs: TIMEOUT_MS,
    scope: { permission: "net:fetch", hosts: [MET_HOST] },
  });
  const body = json(answer);
  const expiry = Date.parse(header(answer.headers, "expires") ?? "");
  const expires = Number.isFinite(expiry) ? Math.max(expiry, now + MIN_KEEP_MS) : now + KEEP_MS;
  return { body, kept: { key, body, expires } };
}

/** The weather part for [from, to): unset with no place, offline when it cannot be had. */
export async function weatherFor(
  fetch: NetFetch,
  place: Place | undefined,
  kept: Kept | undefined,
  from: number,
  to: number,
  now = from,
): Promise<{ weather: Weather; kept?: Kept }> {
  if (!place) return { weather: "unset" };
  try {
    const got = await fetchForecast(fetch, place, kept, now);
    const read = readForecast(got.body, from, to);
    return { weather: read ? { place: place.name, ...read } : "offline", kept: got.kept };
  } catch {
    return { weather: "offline", ...(kept ? { kept } : {}) };
  }
}

interface Found {
  lat?: string;
  lon?: string;
  name?: string;
  display_name?: string;
}

/** The first place Nominatim finds for `query`, at two decimals; undefined when none. */
export async function findPlace(
  fetch: NetFetch,
  query: string,
  lang: Language,
): Promise<Place | undefined> {
  const params = new URLSearchParams({
    q: query,
    format: "jsonv2",
    limit: "1",
    "accept-language": lang,
  });
  const answer = await fetch({
    url: `https://${PLACE_HOST}/search?${params}`,
    method: "GET",
    headers: { "User-Agent": USER_AGENT, Accept: "application/json" },
    timeoutMs: TIMEOUT_MS,
    scope: { permission: "net:fetch", hosts: [PLACE_HOST] },
  });
  const found = json(answer);
  const first = Array.isArray(found) ? (found[0] as Found | undefined) : undefined;
  const lat = Number(first?.lat);
  const lon = Number(first?.lon);
  if (!first || !Number.isFinite(lat) || !Number.isFinite(lon)) return undefined;
  const name = first.name?.trim() || first.display_name?.split(",")[0]?.trim() || query;
  return { name, lat: rounded(lat), lon: rounded(lon) };
}

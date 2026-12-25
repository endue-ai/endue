/**
 * Where the person is, for the weather and anything else local (ADR 0903): the place they set
 * (Settings › Eris voice › Briefing) first; else, while `desk.eris.briefing.place-auto` is on, the
 * city this computer's network address is in, asked of GeoJS (free, no key, city level); else the
 * city its time zone names, found by name through Nominatim. Never closer than two decimals, about
 * a kilometre. What the network says is kept for an hour, so a morning of questions asks once.
 */
import type { Language } from "@endue-ai/bridge";
import type { Place } from "./settings";
import { findPlace, type NetFetch, rounded, USER_AGENT } from "./weather";

export const GEO_HOST = "get.geojs.io";
/** How long a place found from the network is kept. */
export const HERE_KEEP_MS = 60 * 60_000;
const TIMEOUT_MS = 8_000;

/** Where the place came from: set by the person, the network address, or the time zone. */
export type HereSource = "set" | "network" | "time-zone";

export interface Here extends Place {
  source: HereSource;
  /** Not set by the person: a city, not an address. */
  approximate: boolean;
  country?: string;
  timeZone?: string;
}

export interface HereDeps {
  /** The place the person set, if any. */
  set(): Place | undefined;
  /** Whether finding it is allowed: the setting is on. */
  auto(): boolean;
  /** Whether the network may be asked (the person's grant); asked only when needed. */
  net(): Promise<boolean>;
  fetch: NetFetch;
  lang(): Language;
  /** The computer's IANA time zone, such as Asia/Seoul. */
  timeZone(): string | undefined;
  now(): number;
}

const text = (value: unknown) => (typeof value === "string" ? value.trim() : "");

/** The place in a GeoJS answer, at two decimals; undefined when it names none. */
export function readGeo(body: unknown): Omit<Here, "source" | "approximate"> | undefined {
  if (!body || typeof body !== "object") return undefined;
  const geo = body as Record<string, unknown>;
  const lat = Number(geo.latitude);
  const lon = Number(geo.longitude);
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180)
    return undefined;
  if (lat === 0 && lon === 0) return undefined;
  const name = text(geo.city) || text(geo.region) || text(geo.country);
  if (!name) return undefined;
  const country = text(geo.country);
  const timeZone = text(geo.timezone);
  return {
    name,
    lat: rounded(lat),
    lon: rounded(lon),
    ...(country ? { country } : {}),
    ...(timeZone ? { timeZone } : {}),
  };
}

/** The city an IANA time zone names: Asia/Seoul → Seoul, America/New_York → New York. */
export function zoneCity(zone: string | undefined): string | undefined {
  const parts = (zone ?? "").split("/");
  if (parts.length < 2 || parts[0] === "Etc") return undefined;
  const city = (parts.at(-1) ?? "").replaceAll("_", " ").trim();
  return city || undefined;
}

const decode = (answer: { status: number; body: string; bodyEncoding?: string }) => {
  if (answer.status < 200 || answer.status >= 300) throw new Error(`HTTP ${answer.status}`);
  const raw =
    answer.bodyEncoding === "base64"
      ? new TextDecoder().decode(Uint8Array.from(atob(answer.body), (c) => c.charCodeAt(0)))
      : answer.body;
  return JSON.parse(raw) as unknown;
};

/** A finder that keeps what the network said for an hour. */
export function hereFinder(deps: HereDeps): () => Promise<Here | undefined> {
  let kept: { here: Here; at: number } | undefined;
  const network = async (): Promise<Here | undefined> => {
    const answer = await deps.fetch({
      url: `https://${GEO_HOST}/v1/ip/geo.json`,
      method: "GET",
      headers: { "User-Agent": USER_AGENT, Accept: "application/json" },
      timeoutMs: TIMEOUT_MS,
      scope: { permission: "net:fetch", hosts: [GEO_HOST] },
    });
    const geo = readGeo(decode(answer));
    return geo && { ...geo, source: "network", approximate: true };
  };
  const zone = async (): Promise<Here | undefined> => {
    const timeZone = deps.timeZone();
    const city = zoneCity(timeZone);
    if (!city) return undefined;
    const found = await findPlace(deps.fetch, city, deps.lang());
    return found && { ...found, source: "time-zone", approximate: true, timeZone };
  };
  return async () => {
    const set = deps.set();
    if (set) return { ...set, source: "set", approximate: false };
    if (!deps.auto()) return undefined;
    if (kept && deps.now() - kept.at < HERE_KEEP_MS) return kept.here;
    if (!(await deps.net())) return undefined;
    const here = (await network().catch(() => undefined)) ?? (await zone().catch(() => undefined));
    if (here) kept = { here, at: deps.now() };
    return here;
  };
}

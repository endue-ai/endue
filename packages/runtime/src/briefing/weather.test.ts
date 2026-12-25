// The briefing's weather: MET Norway's forecast and a place found by name (ADR 0626, #1274).
import type { NetFetchParams, NetFetchResult } from "@endue-ai/bridge";
import { describe, expect, it, vi } from "vitest";
import { fetchForecast, findPlace, readForecast, skyOf } from "./weather";
import { metBody } from "./weather-fixtures";

const HOUR = 3600_000;
const NOW = Date.parse("2026-12-13T22:00:00Z");
const SEOUL = { name: "Seoul", lat: 37.5666791, lon: 126.9782914 };

/** A compact forecast: one entry an hour for 30 hours, warmest in the afternoon. */
const body = (symbol = "partlycloudy_day") => ({
  type: "Feature",
  properties: {
    timeseries: Array.from({ length: 30 }, (_, i) => ({
      time: new Date(NOW + i * HOUR).toISOString(),
      data: {
        instant: {
          details: { air_temperature: i === 0 ? 2.6 : i === 8 ? 8.4 : i === 20 ? -1.2 : 3 },
        },
        next_1_hours: { summary: { symbol_code: i === 5 ? "lightrain" : "cloudy" } },
        next_6_hours: { summary: { symbol_code: i === 3 ? symbol : "cloudy" } },
      },
    })),
  },
});

const answer = (json: unknown, headers: Record<string, string> = {}, status = 200) =>
  ({ status, headers, body: JSON.stringify(json), bodyEncoding: "utf8" }) as NetFetchResult;

describe("the briefing's weather", () => {
  it("MET Norway's compact forecast becomes now, high, low and sky", () => {
    expect(readForecast(body(), NOW, NOW + 24 * HOUR)).toEqual({
      now: 3,
      high: 8,
      low: -1,
      sky: "cloudy",
    });
    expect(readForecast(body("heavyrainandthunder"), NOW, NOW + 24 * HOUR)?.sky).toBe("storm");
    expect(readForecast({ properties: { timeseries: [] } }, NOW, NOW + HOUR)).toBeUndefined();
    expect(readForecast("nonsense", NOW, NOW + HOUR)).toBeUndefined();
    const words = {
      clearsky_day: "clear",
      fair_night: "partly",
      partlycloudy_polartwilight: "partly",
      cloudy: "cloudy",
      lightrainshowers_day: "rain",
      heavysleet: "snow",
      snow: "snow",
      fog: "fog",
      rainandthunder: "storm",
    } as const;
    for (const [symbol, sky] of Object.entries(words)) expect(skyOf(symbol)).toBe(sky);
  });

  it("a forecast is fetched through net.fetch with the desk's User-Agent and the place at two decimals, and kept until it expires", async () => {
    const asked: NetFetchParams[] = [];
    const fetch = vi.fn(async (params: NetFetchParams) => {
      asked.push(params);
      return answer(body(), { expires: new Date(NOW + HOUR).toUTCString() });
    });
    const first = await fetchForecast(fetch, SEOUL, undefined, NOW);
    expect(asked).toHaveLength(1);
    const url = new URL(asked[0]?.url ?? "");
    expect(url.host).toBe("api.met.no");
    expect(url.searchParams.get("lat")).toBe("37.57");
    expect(url.searchParams.get("lon")).toBe("126.98");
    expect(asked[0]?.headers?.["User-Agent"]).toMatch(/endue/u);
    expect(asked[0]?.scope).toEqual({ permission: "net:fetch", hosts: ["api.met.no"] });
    // Kept until it expires: no request for the same place before then.
    const again = await fetchForecast(fetch, SEOUL, first.kept, NOW + 10 * 60_000);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(again.body).toEqual(first.body);
    await fetchForecast(fetch, SEOUL, first.kept, NOW + 2 * HOUR);
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it("the hour a window begins in counts, up to the last minute of the day", () => {
    const warm = metBody(NOW, (ms) => ({ t: ms < NOW + HOUR ? 4 : 1 }));
    const minutes = (n: number) => NOW + n * 60_000;
    expect(readForecast(warm, minutes(20), NOW + 3 * HOUR)).toMatchObject({ now: 4, low: 1 });
    // 59 minutes past it, with the window's end a minute off.
    expect(readForecast(warm, minutes(59), minutes(60))).toMatchObject({ now: 4, high: 4, low: 4 });
    expect(readForecast(warm, minutes(60), NOW + 3 * HOUR)).toMatchObject({ now: 1, high: 1 });
  });

  it("rain after the window is none of its own", () => {
    const rain = metBody(NOW, (ms) => ({
      t: 5,
      symbol: ms >= NOW + 6 * HOUR ? "rain" : "clearsky_night",
    }));
    expect(readForecast(rain, NOW, NOW + 6 * HOUR)?.sky).toBe("clear");
    expect(readForecast(rain, NOW, NOW + 7 * HOUR)?.sky).toBe("rain");
  });

  it("a place search keeps the first result's name and coordinates", async () => {
    const asked: NetFetchParams[] = [];
    const fetch = vi.fn(async (params: NetFetchParams) => {
      asked.push(params);
      return answer([
        { lat: "37.5666791", lon: "126.9782914", name: "서울", display_name: "서울, 대한민국" },
      ]);
    });
    expect(await findPlace(fetch, "서울", "ko")).toEqual({ name: "서울", lat: 37.57, lon: 126.98 });
    const url = new URL(asked[0]?.url ?? "");
    expect(url.host).toBe("nominatim.openstreetmap.org");
    expect(url.searchParams.get("q")).toBe("서울");
    expect(url.searchParams.get("limit")).toBe("1");
    expect(asked[0]?.headers?.["User-Agent"]).toMatch(/endue/u);
    const empty = vi.fn(async () => answer([]));
    expect(await findPlace(empty, "Nowhere", "en")).toBeUndefined();
  });
});

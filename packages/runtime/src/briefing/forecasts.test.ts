// The forecasts the desk keeps (ADR 1002).
import type { NetFetchParams } from "@endue-ai/bridge";
import { describe, expect, it, vi } from "vitest";
import { type ForecastsDeps, forecastsOf } from "./forecasts";
import type { Kept } from "./weather";
import { answered, HOUR } from "./weather-fixtures";

const SEOUL = { name: "Seoul", lat: 37.5666, lon: 126.978 };

function desk(over: Partial<ForecastsDeps> = {}) {
  let now = 1_000_000;
  let own: Kept | undefined;
  const fetch = vi.fn(async (params: NetFetchParams) =>
    answered({ url: params.url, at: now }, { expires: new Date(now + HOUR).toUTCString() }),
  );
  const forecast = forecastsOf({
    fetch,
    net: async () => true,
    now: () => now,
    here: { get: () => own, set: (kept) => (own = kept) },
    ...over,
  });
  return { forecast, fetch, tick: (ms: number) => (now += ms), own: () => own };
}

describe("the forecasts the desk keeps", () => {
  it("asks once for a place until its forecast expires", async () => {
    const d = desk();
    const first = await d.forecast(SEOUL, true);
    expect(await d.forecast(SEOUL, true)).toEqual(first);
    expect(d.fetch).toHaveBeenCalledTimes(1);
    d.tick(2 * HOUR);
    expect(await d.forecast(SEOUL, true)).not.toEqual(first);
    expect(d.fetch).toHaveBeenCalledTimes(2);
  });

  it("keeps the one for where the person is, whichever others are asked for", async () => {
    const d = desk();
    await d.forecast(SEOUL, true);
    expect(d.own()?.key).toBe("37.57,126.98");
    for (let lat = 0; lat < 20; lat += 1) await d.forecast({ name: `${lat}`, lat, lon: 1 });
    expect(d.own()?.key).toBe("37.57,126.98");
    expect(d.fetch).toHaveBeenCalledTimes(21);
    // The last few are kept, the first ones not; and hers is there whoever asks for it.
    await d.forecast({ name: "19", lat: 19, lon: 1 });
    await d.forecast({ name: "Seoul by name", lat: 37.57, lon: 126.98 });
    expect(d.fetch).toHaveBeenCalledTimes(21);
    await d.forecast({ name: "0", lat: 0, lon: 1 });
    expect(d.fetch).toHaveBeenCalledTimes(22);
  });

  it("has none without the network or the person's leave, and asks nothing then", async () => {
    const refused = desk({ net: async () => false });
    expect(await refused.forecast(SEOUL, true)).toBeUndefined();
    expect(refused.fetch).not.toHaveBeenCalled();
    const down = desk({ fetch: async () => Promise.reject(new Error("offline")) });
    expect(await down.forecast(SEOUL)).toBeUndefined();
    const broken = desk({ fetch: async () => answered("no", {}, 503) });
    expect(await broken.forecast(SEOUL, true)).toBeUndefined();
    expect(broken.own()).toBeUndefined();
  });
});

// Where the person is (ADR 0903): the place set, else the network address's city, else the time
// zone's; and the command Eris asks with.
import type { NetFetchParams, NetFetchResult } from "@endue-ai/bridge";
import { describe, expect, it, vi } from "vitest";
import type { CommandSpec } from "../commands";
import {
  GEO_HOST,
  HERE_KEEP_MS,
  type Here,
  type HereDeps,
  hereFinder,
  readGeo,
  zoneCity,
} from "./here";
import { defineHereCommand, HERE } from "./here-commands";

const answer = (json: unknown, status = 200) =>
  ({ status, headers: {}, body: JSON.stringify(json), bodyEncoding: "utf8" }) as NetFetchResult;
const GEO = {
  latitude: "37.5665",
  longitude: "126.978",
  city: "Seoul",
  region: "Seoul",
  country: "South Korea",
  timezone: "Asia/Seoul",
  ip: "203.0.113.7",
};

function finder(
  over: Partial<HereDeps> = {},
  geo: () => Promise<NetFetchResult> = async () => answer(GEO),
) {
  let now = 1_000;
  const fetch = vi.fn(async (p: NetFetchParams) =>
    p.url.includes(GEO_HOST)
      ? geo()
      : answer([{ lat: "40.7128", lon: "-74.006", name: "New York" }]),
  );
  const deps: HereDeps = {
    set: () => undefined,
    auto: () => true,
    net: async () => true,
    fetch,
    lang: () => "ko",
    timeZone: () => "America/New_York",
    now: () => now,
    ...over,
  };
  return { here: hereFinder(deps), fetch, tick: (ms: number) => (now += ms) };
}

describe("where the person is", () => {
  it("is the place they set, exact, with nothing asked of the network", async () => {
    const f = finder({ set: () => ({ name: "Busan", lat: 35.18, lon: 129.08 }) });
    expect(await f.here()).toEqual({
      name: "Busan",
      lat: 35.18,
      lon: 129.08,
      source: "set",
      approximate: false,
    });
    expect(f.fetch).not.toHaveBeenCalled();
  });

  it("is the network address's city at two decimals, its address never kept, asked once an hour", async () => {
    const f = finder();
    const here = await f.here();
    expect(here).toEqual({
      name: "Seoul",
      lat: 37.57,
      lon: 126.98,
      country: "South Korea",
      timeZone: "Asia/Seoul",
      source: "network",
      approximate: true,
    });
    expect(JSON.stringify(here)).not.toContain("203.0.113.7");
    expect(f.fetch.mock.calls[0]?.[0]).toMatchObject({
      url: `https://${GEO_HOST}/v1/ip/geo.json`,
      scope: { permission: "net:fetch", hosts: [GEO_HOST] },
    });
    f.tick(HERE_KEEP_MS - 1);
    await f.here();
    expect(f.fetch).toHaveBeenCalledTimes(1);
    f.tick(1);
    await f.here();
    expect(f.fetch).toHaveBeenCalledTimes(2);
  });

  it("falls back to the time zone's city when the network address names none", async () => {
    for (const geo of [
      async () => answer({ latitude: "nan" }),
      async () => answer({ latitude: "0", longitude: "0", city: "Null Island" }),
      async () => answer({}, 503),
      async () => {
        throw new Error("offline");
      },
    ]) {
      const f = finder({}, geo);
      expect(await f.here()).toMatchObject({
        name: "New York",
        lat: 40.71,
        lon: -74.01,
        source: "time-zone",
      });
    }
  });

  it("is nothing when finding is off, the network is refused, or nothing answers", async () => {
    expect(await finder({ auto: () => false }).here()).toBeUndefined();
    const refused = finder({ net: async () => false });
    expect(await refused.here()).toBeUndefined();
    expect(refused.fetch).not.toHaveBeenCalled();
    const lost = finder({ timeZone: () => "UTC" }, async () => answer({}, 500));
    expect(await lost.here()).toBeUndefined();
    // Nothing found is not kept: the next question asks again.
    await lost.here();
    expect(lost.fetch).toHaveBeenCalledTimes(2);
  });

  it("reads a GeoJS answer's region or country when it names no city", () => {
    expect(readGeo({ ...GEO, city: "" })?.name).toBe("Seoul");
    expect(readGeo({ ...GEO, city: " ", region: "" })?.name).toBe("South Korea");
    expect(readGeo({ latitude: "37", longitude: "127" })).toBeUndefined();
    expect(readGeo({ latitude: "91", longitude: "127", city: "x" })).toBeUndefined();
    expect(readGeo(null)).toBeUndefined();
  });

  it("names the city of a time zone, and none for UTC or Etc", () => {
    expect(zoneCity("Asia/Seoul")).toBe("Seoul");
    expect(zoneCity("America/Argentina/Buenos_Aires")).toBe("Buenos Aires");
    expect(zoneCity("Etc/GMT+9")).toBeUndefined();
    expect(zoneCity("UTC")).toBeUndefined();
    expect(zoneCity(undefined)).toBeUndefined();
  });
});

describe("desk.place.here", () => {
  const define = (here: Here | undefined) => {
    const specs = new Map<string, CommandSpec>();
    const define = (id: string, spec: CommandSpec) => {
      specs.set(id, spec);
      return () => specs.delete(id);
    };
    const off = defineHereCommand({ define }, { here: async () => here, lang: () => "ko" });
    return { off, specs, run: () => specs.get(HERE)?.run({}, { caller: "agent:eris" }) };
  };

  it("answers where the person is, saying that it is approximate", async () => {
    const seoul: Here = {
      name: "Seoul",
      lat: 37.57,
      lon: 126.98,
      source: "network",
      approximate: true,
    };
    const d = define(seoul);
    expect(await d.run()).toEqual(seoul);
    d.off();
    expect(d.specs.size).toBe(0);
    expect(await define(undefined).run()).toEqual({ found: false });
  });
});

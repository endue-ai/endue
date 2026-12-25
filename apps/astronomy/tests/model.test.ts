import { expect, it } from "vitest";
import { civilDay, historicalDates } from "../ui/calendars.js";
import { bodies, byId, children } from "../ui/catalog.js";
import { Clock, DAY, FIRST, jd, LAST } from "../ui/clock.js";
import { orbitAt, position } from "../ui/orbits.js";
import { sky, solarTerms } from "../ui/sky.js";

it("keeps continuous time across speed changes, rewinds, pauses and stops at both boundaries", () => {
  let wall = 0;
  const start = Date.UTC(2000, 0, 1, 12);
  const clock = new Clock(start, () => wall);
  wall += 1000;
  clock.setRate(86400);
  wall += 1000;
  expect(clock.read()).toBe(start + 1000 + DAY);
  clock.setRate(-86400);
  wall += 1000;
  expect(clock.read()).toBe(start + 1000);
  clock.seek(FIRST);
  expect(clock.rate).toBe(0);
  clock.setRate(-1);
  wall += 1000;
  expect(clock.read()).toBe(FIRST);
  expect(clock.rate).toBe(0);
  clock.seek(LAST - 100);
  clock.setRate(1);
  wall += 200;
  expect(clock.read()).toBe(LAST);
  expect(clock.rate).toBe(0);
});

it("resumes the wall clock after system sleep or a time correction", () => {
  let utc = Date.UTC(2025, 0, 1);
  const clock = new Clock(
    undefined,
    () => 0,
    () => utc,
  );
  utc += DAY;
  expect(clock.read()).toBe(utc);
  clock.setRate(0);
  utc += DAY;
  expect(clock.read()).toBe(utc - DAY);
  clock.resumeLive();
  expect(clock.read()).toBe(utc);
});

it("resolves every host and draws only bodies with orbital elements", () => {
  expect(new Set(bodies.map((b) => b.id)).size).toBe(bodies.length);
  expect(children("sun").filter((b) => b.kind === "planet")).toHaveLength(8);
  expect(children("sun").filter((b) => b.kind === "dwarf")).toHaveLength(5);
  expect(children("jupiter").some((b) => b.name === "Io")).toBe(true);
  expect(children("sb-134340")).toHaveLength(5);
  expect(children("uranus").filter((b) => b.name === "Puck")).toHaveLength(1);
  expect(bodies.filter((b) => b.kind === "moon").length).toBeGreaterThan(900);
  for (const body of bodies) {
    if (body.parent) expect(byId.has(body.parent)).toBe(true);
    const orbit = orbitAt(body, 2451545);
    if (orbit) {
      const p = position(orbit);
      expect(p.every(Number.isFinite)).toBe(true);
      expect(Math.hypot(...p)).toBeGreaterThan(0);
    }
  }
  const earth = position(orbitAt(byId.get("earth"), 2451545));
  expect(earth[0]).toBeCloseTo(-0.1772, 3);
  expect(earth[1]).toBeCloseTo(0.9672, 3);
  expect(orbitAt(byId.get("m-s2009s1"), 2451545)).toBeNull();
});

it("finds all 24 crossings in chronological order including the March equinox", () => {
  const terms = solarTerms(2024);
  expect(terms.map((x) => x.index)).toEqual([...Array(24)].map((_, i) => (19 + i) % 24));
  const march = terms.find((x) => x.index === 0);
  expect(Math.abs((march?.time ?? NaN) - Date.parse("2024-03-20T03:06Z"))).toBeLessThan(20 * 60000);
  expect(sky(Date.parse("2024-04-08T18:20Z")).light).toBeLessThan(0.01);
  expect(sky(Date.parse("2024-03-25T07:00Z")).light).toBeGreaterThan(0.99);
});

it("computes civil-day boundaries, Julian dates and ISO week-years independently of the device zone", () => {
  expect(jd(Date.UTC(2000, 0, 1, 12))).toBe(2451545);
  const ms = Date.parse("2021-01-03T15:01Z");
  expect(historicalDates(civilDay(ms, "Asia/Seoul")).week).toBe("2021-W01-1");
  expect(historicalDates(civilDay(ms, "UTC")).week).toBe("2020-W53-7");
  expect(historicalDates(Date.UTC(2000, 0, 1)).julian).toBe("1999-12-19");
  expect(historicalDates(Date.UTC(2012, 11, 21)).longCount).toBe("13.0.0.0.0");
});

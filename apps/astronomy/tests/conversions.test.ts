import { expect, it } from "vitest";
import { calendarFormats } from "../ui/calendars.js";
import { readSmallBody } from "../ui/import-body.js";
import { findLunarDate, seoulLunar } from "../ui/lunar-jump.js";
import { atomicTimes } from "../ui/time-scales.js";

it("distinguishes a leap month from its ordinary month and rejects a nonexistent lunar date", () => {
  const leap = findLunarDate(2023, 2, 1, true);
  expect(leap).toBe(Date.parse("2023-03-22T03:00Z"));
  expect(seoulLunar(leap)).toEqual({ year: 2023, month: 2, day: 1, leap: true });
  expect(findLunarDate(2023, 2, 1, false)).toBe(Date.parse("2023-02-20T03:00Z"));
  expect(findLunarDate(2024, 2, 1, true)).toBeNull();
  const formats = calendarFormats("ko", "Asia/Seoul");
  expect(formats.find((f) => f.id === "dangi")?.format.format(leap ?? 0)).toContain("윤2월");
});

it("carries the leap second offset into TAI, TT and GPS only inside their coverage", () => {
  expect(atomicTimes(Date.UTC(2017, 0, 1))).toEqual({
    tai: "2017-01-01 00:00:37.000",
    tt: "2017-01-01 00:01:09.184",
    gps: "2017-01-01 00:00:18.000",
  });
  expect(atomicTimes(Date.UTC(1972, 0, 1))?.gps).toBeNull();
  expect(atomicTimes(Date.UTC(1970, 0, 1))).toBeNull();
  expect(atomicTimes(Date.UTC(2030, 0, 1))).toBeNull();
});

it("accepts single-object JPL elliptical orbits and rejects missing or unsupported elements", () => {
  const record = {
    object: { des: "test", fullname: "Test asteroid", kind: "an" },
    orbit: {
      equinox: "J2000",
      epoch: "2451545",
      elements: Object.entries({ a: 2, e: 0.2, i: 3, om: 4, w: 5, ma: 6, per: 1033 }).map(
        ([name, value]) => ({ name, value: String(value) }),
      ),
    },
  };
  expect(readSmallBody(record)).toMatchObject({
    name: "Test asteroid",
    elements: [2451545, 2, 0.2, 3, 4, 5, 6, 1033],
  });
  record.orbit.elements = record.orbit.elements.map((el) =>
    el.name === "e" ? { ...el, value: "1.2" } : el,
  );
  expect(() => readSmallBody(record)).toThrow();
  record.orbit.elements = record.orbit.elements
    .filter((el) => el.name !== "per")
    .map((el) => (el.name === "e" ? { ...el, value: "0.2" } : el));
  expect(() => readSmallBody(record)).toThrow();
});

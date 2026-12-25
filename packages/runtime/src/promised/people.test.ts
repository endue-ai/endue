/** Whom a call is with and whom a promise goes to (ADR 0951): two that fit are nobody. */
import type { EventItem, PersonRef } from "@endue-ai/bridge";
import { describe, expect, it } from "vitest";
import { fits, goesTo, type Meeting, meetingNow, onlyOther, usualCalendar } from "./people";

const NOW = Date.UTC(2026, 11, 24, 5, 24);
const event = (more: Partial<EventItem> & { from: number; to: number }): EventItem => {
  const { from, to, ...rest } = more;
  return {
    id: `e${from}`,
    kind: "event",
    title: `e${from}`,
    source: { connector: "desk.calendar", instance: "local" },
    start: new Date(NOW + from * 60_000).toISOString(),
    end: new Date(NOW + to * 60_000).toISOString(),
    allDay: false,
    attendees: [{ name: "Sarah" }],
    raw: { calendarId: "work" },
    ...rest,
  } as EventItem;
};
const reads = (items: EventItem[], allowed = true) => ({
  allowed: async () => allowed,
  query: async () => items as never,
});
const sarah: PersonRef = { name: "Sarah Kim", email: "sarah@northwind.example" };
const dev: PersonRef = { name: "Dev", email: "dev@northwind.example" };
const meeting = (...others: PersonRef[]): Meeting => ({ title: "t", others });
const contacts = (people: unknown) => ({
  has: () => true,
  run: async () => ({ people }),
});

describe("the meeting on now", () => {
  it("is the one with others in it that began nearest to now", async () => {
    const found = await meetingNow(
      reads([
        event({ from: -180, to: 30, title: "long" }),
        event({ from: -5, to: 25, title: "call" }),
        event({ from: -1, to: 25, title: "focus time", attendees: [] }),
        event({ from: 0, to: 600, title: "holiday", allDay: true }),
      ]),
      NOW,
    );
    expect(found).toEqual({ title: "call", others: [{ name: "Sarah" }], calendar: "work" });
  });

  it("is none where the person keeps their calendar to themselves, or it cannot be read", async () => {
    expect(await meetingNow(reads([event({ from: 0, to: 9 })], false), NOW)).toBeUndefined();
    const broken = { allowed: async () => true, query: () => Promise.reject(new Error("no")) };
    expect(await meetingNow(broken, NOW)).toBeUndefined();
    expect(await usualCalendar(broken)).toBeUndefined();
  });

  it("names the other only in a call of two", () => {
    expect(onlyOther(meeting(sarah))).toBe("Sarah");
    expect(onlyOther(meeting({ email: "jun@example.com" }))).toBe("jun");
    expect(onlyOther(meeting(sarah, dev))).toBeUndefined();
    expect(onlyOther(undefined)).toBeUndefined();
  });
});

describe("whom a promise goes to", () => {
  const none = { has: () => false, run: async () => undefined };

  it("is everyone in the call who has an address, when nobody was named", async () => {
    expect(await goesTo(none, meeting(sarah, dev, { name: "Jo" }), undefined)).toEqual([
      sarah,
      dev,
    ]);
    expect(await goesTo(none, undefined, undefined)).toEqual([]);
  });

  it("is the one named: first name, whole name, 님, any case", async () => {
    for (const said of ["Sarah", "sarah kim", "SARAH님", "Kim"])
      expect(await goesTo(none, meeting(sarah, dev), said)).toEqual([sarah]);
    expect(fits("S", sarah)).toBe(false);
    expect(fits("Sar", sarah)).toBe(false);
  });

  it("is nobody when two fit, in the call or in the contacts", async () => {
    const other = { name: "Sarah Lee", email: "lee@example.com" };
    expect(await goesTo(none, meeting(sarah, other), "Sarah")).toEqual([]);
    const two = contacts([
      { name: "김지우", emails: ["a@example.com"] },
      { name: "김지우", emails: ["b@example.com"] },
    ]);
    expect(await goesTo(two, undefined, "김지우")).toEqual([]);
  });

  it("finds an address in the contacts, as a text or as a labelled one, and takes no other", async () => {
    const one = contacts([
      { name: "김지우", emails: [{ label: "work", value: "ji@example.com" }] },
    ]);
    expect(await goesTo(one, undefined, "김지우 님")).toEqual([
      { name: "김지우", email: "ji@example.com" },
    ]);
    const odd = contacts([{ name: "김지우", emails: ["not an address"] }, null, { emails: [] }]);
    expect(await goesTo(odd, undefined, "김지우")).toEqual([]);
    expect(await goesTo(contacts("?"), undefined, "김지우")).toEqual([]);
  });
});

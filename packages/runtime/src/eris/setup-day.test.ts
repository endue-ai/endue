// What turning on the calendar or reminders in her walk gives at once (ADR 0816): the source is
// connected and read now, the desk may read the events, and she says tomorrow from them.
import type { EventItem } from "@endue-ai/bridge";
import { describe, expect, it, vi } from "vitest";
import { connectSource, dayLine, mayReadEvents, payoff, SOURCE_OF, tomorrowOf } from "./setup-day";

/** Local time, so the words read the same in every time zone. */
const at = (day: number, hour: number, minute = 0) =>
  new Date(2026, 11, day, hour, minute).toISOString();

const event = (title: string, start: string, end: string, more: Partial<EventItem> = {}) =>
  ({
    id: title,
    kind: "event",
    title,
    start,
    end,
    updatedAt: start,
    source: { connector: "desk.calendar", instance: "default" },
    ...more,
  }) as EventItem;

const STAND_UP = event("Stand-up", at(19, 9), at(19, 9, 15));
const REVIEW = event("Design review", at(19, 10), at(19, 11));
const CALL = event("Call with Sam", at(19, 10, 30), at(19, 11));
const HOLIDAY = event("Holiday", at(19, 0), at(20, 0), { allDay: true });

function core(
  options: { listed?: boolean; held?: boolean; items?: EventItem[]; refuse?: string[] } = {},
) {
  return {
    call: vi.fn(async (method: string, _params?: unknown) => {
      if (options.refuse?.includes(method)) throw Error(`refused ${method}`);
      if (method === "connector.list") {
        const instances = options.listed ? [{ instance: "default" }] : [];
        return {
          connectors: [
            { id: "desk.calendar", instances },
            { id: "desk.reminders", instances },
          ],
        };
      }
      if (method === "connector.connect") return { instance: "default" };
      if (method === "connector.sync") return { started: true };
      if (method === "perm.query") return { grants: options.held ? [{}] : [] };
      if (method === "perm.grant") return {};
      if (method === "data.query") return { items: options.items ?? [] };
      throw Error(`unexpected ${method}`);
    }),
  };
}

const methods = (c: ReturnType<typeof core>) => c.call.mock.calls.map(([method]) => method);

describe("tomorrow in her words", () => {
  it("says how many and the first, in the desk's language", () => {
    expect(dayLine("en", [STAND_UP, REVIEW])).toMatch(
      /^Tomorrow you have 2 events, starting with Stand-up at .+\.$/,
    );
    expect(dayLine("en", [REVIEW])).toMatch(/^Tomorrow you have 1 event: Design review at .+\.$/);
    expect(dayLine("ko", [STAND_UP, REVIEW])).toMatch(
      /^내일 일정은 2개예요\. 첫 일정은 .+, Stand-up\.$/,
    );
  });

  it("names two that overlap", () => {
    const line = dayLine("en", [STAND_UP, REVIEW, CALL]);
    expect(line).toMatch(/^Tomorrow you have 3 events, starting with Stand-up at .+\. At .+, /);
    expect(line).toMatch(/Design review and Call with Sam overlap\.$/);
  });

  it("counts a day of whole-day events only, and says a clear day", () => {
    expect(dayLine("en", [HOLIDAY])).toBe("Tomorrow you have 1 event.");
    expect(dayLine("en", [])).toBe("Tomorrow your calendar is clear.");
    expect(dayLine("ko", [])).toBe("내일은 일정이 비어 있어요.");
  });

  it("keeps a long title short", () => {
    const long = event("A".repeat(80), at(19, 9), at(19, 10));
    expect(dayLine("en", [long])).toContain(`${"A".repeat(39)}…`);
  });
});

describe("the source a permission feeds", () => {
  it("is connected where it is not, then read now", async () => {
    const c = core();
    expect(await connectSource(c, "calendar")).toBe(true);
    expect(methods(c)).toEqual(["connector.list", "connector.connect", "connector.sync"]);
    expect(c.call).toHaveBeenCalledWith("connector.connect", {
      connector: "desk.calendar",
      scope: { permission: "connector:manage" },
    });
    expect(c.call).toHaveBeenCalledWith("connector.sync", {
      connector: "desk.calendar",
      instance: "default",
      scope: { permission: "connector:manage" },
    });
  });

  it("is only read where it is connected already", async () => {
    const c = core({ listed: true });
    expect(await connectSource(c, "reminders")).toBe(true);
    expect(methods(c)).toEqual(["connector.list", "connector.sync"]);
    expect(c.call).toHaveBeenLastCalledWith(
      "connector.sync",
      expect.objectContaining({ connector: SOURCE_OF.reminders }),
    );
  });

  it("is none for the other permissions, and false where connecting fails", async () => {
    const none = core();
    expect(await connectSource(none, "accessibility")).toBe(false);
    expect(none.call).not.toHaveBeenCalled();
    expect(await connectSource(core({ refuse: ["connector.connect"] }), "calendar")).toBe(false);
  });
});

describe("reading the calendar", () => {
  it("is granted to the desk once, for events", async () => {
    const c = core();
    expect(await mayReadEvents(c)).toBe(true);
    expect(c.call).toHaveBeenLastCalledWith("perm.grant", {
      caller: "desk",
      permission: { permission: "data:read", kinds: ["event"] },
      duration: "always",
      reason: expect.any(String),
      scope: { permission: "perm:manage" },
    });
    const held = core({ held: true });
    expect(await mayReadEvents(held)).toBe(true);
    expect(methods(held)).toEqual(["perm.query"]);
  });

  it("reads tomorrow, from midnight to midnight, earliest first", async () => {
    const c = core({ items: [STAND_UP] });
    const now = new Date(2026, 11, 18, 15, 20).getTime();
    expect(await tomorrowOf(c, now)).toEqual([STAND_UP]);
    expect(c.call).toHaveBeenCalledWith("data.query", {
      scope: { permission: "data:read", kinds: ["event"] },
      query: {
        kinds: ["event"],
        where: [
          { field: "start", op: "gte", value: new Date(2026, 11, 19).toISOString() },
          { field: "start", op: "lt", value: new Date(2026, 11, 20).toISOString() },
        ],
        sort: [{ field: "start", dir: "asc" }],
        limit: 20,
      },
    });
  });
});

describe("what a permission gives at once", () => {
  const now = new Date(2026, 11, 18, 15, 20).getTime();

  it("for the calendar: connected, readable, and tomorrow said", async () => {
    const c = core({ items: [STAND_UP, REVIEW] });
    expect(await payoff(c, "calendar", "en", now)).toMatch(/^Tomorrow you have 2 events/);
    expect(methods(c)).toEqual([
      "connector.list",
      "connector.connect",
      "connector.sync",
      "perm.query",
      "perm.grant",
      "data.query",
    ]);
  });

  it("for reminders: connected, nothing said", async () => {
    const c = core();
    expect(await payoff(c, "reminders", "en", now)).toBeUndefined();
    expect(methods(c)).toEqual(["connector.list", "connector.connect", "connector.sync"]);
  });

  it("nothing where the calendar could not be connected or read", async () => {
    expect(
      await payoff(core({ refuse: ["connector.sync"] }), "calendar", "en", now),
    ).toBeUndefined();
    expect(await payoff(core({ refuse: ["perm.grant"] }), "calendar", "en", now)).toBeUndefined();
    expect(await payoff(core({ refuse: ["data.query"] }), "calendar", "en", now)).toBeUndefined();
    expect(await payoff(core(), "screenRecording", "en", now)).toBeUndefined();
  });
});

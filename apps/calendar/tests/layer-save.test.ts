// Edits to the system calendar's events (ADR 0481): add, update and delete on a system calendar keep
// pending changes of that calendar, and save for it sends the batch to desk.calendar.save, made for the
// agent that asked, so the person sees the core's one card. Stands in for the e2e: the browser desk
// has no system calendar.
import { describe, expect, it } from "vitest";
import type { EventItem, Permission } from "../../../packages/bridge/src/index";
import { disk, mount } from "./harness";

const LAYER: Permission = { permission: "data:read", kinds: ["event"], sources: ["desk.calendar"] };
const SOURCE = { connector: "desk.calendar", instance: "default" };

const event = (id: string, title: string, start: string, end: string): EventItem => ({
  id,
  source: SOURCE,
  kind: "event",
  title,
  updatedAt: "2026-10-29T00:00:00Z",
  start,
  end,
  calendar: "Work",
  raw: { calendarId: "cal-work" },
});

const REVIEW = event(
  "ev-review",
  "Design review",
  "2026-10-30T15:00:00+09:00",
  "2026-10-30T16:00:00+09:00",
);
const LUNCH = event("ev-lunch", "Lunch", "2026-10-30T12:00:00+09:00", "2026-10-30T13:00:00+09:00");

describe("a system calendar's edits", () => {
  it("queue for the layer and save as one batch made for the asking agent", async () => {
    const saved: unknown[] = [];
    const mounted = await mount({
      handlers: disk({}),
      grants: [LAYER],
      items: [REVIEW, LUNCH],
      commands: {
        "desk.calendar.save": (args) => {
          saved.push(args);
          return { saved: 3, calendar: "cal-work" };
        },
      },
    });
    const { host } = mounted;
    const span = { from: "2026-10-30", to: "2026-10-31" };
    const found = (await host.command("endue.calendar.events", span)) as { items: EventItem[] };
    const shown = (title: string) => found.items.find((item) => item.title === title);
    const review = shown("Design review");
    const lunch = shown("Lunch");
    expect(review?.id).toMatch(/^system:/);

    await host.command("endue.calendar.update", {
      id: review?.id,
      start: review?.start,
      newStart: "2026-10-30T16:00",
    });
    await host.command("endue.calendar.delete", { id: lunch?.id, start: lunch?.start });
    const added = await host.command("endue.calendar.add", {
      calendar: "Work",
      title: "Gym",
      start: "2026-10-30T18:00",
    });
    expect(added).toEqual({ calendar: "Work", pending: 3 });
    expect(saved).toEqual([]);

    host.emit({
      event: "cmd.invoked",
      data: {
        id: "endue.calendar.save",
        invocationId: "save-work",
        caller: "agent:eris",
        args: { calendar: "Work" },
      },
    });
    await mounted.settle();
    expect(saved).toEqual([
      {
        calendar: "cal-work",
        changes: [
          { do: "update", id: "ev-review", span: "this", start: "2026-10-30T16:00:00+09:00" },
          { do: "delete", id: "ev-lunch", span: "this" },
          {
            do: "add",
            title: "Gym",
            start: "2026-10-30T18:00:00+09:00",
            end: "2026-10-30T19:00:00+09:00",
          },
        ],
      },
    ]);
    const invoked = mounted.params("cmd.invoke") as Array<{ id: string; onBehalfOf?: string }>;
    expect(invoked.find((p) => p.id === "desk.calendar.save")?.onBehalfOf).toBe("agent:eris");
    expect(mounted.params("cmd.answer")).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          invocationId: "save-work",
          result: expect.objectContaining({ calendar: "Work", saved: 3 }),
        }),
      ]),
    );
    // The batch went: a second save has nothing to send.
    expect(
      await host.command("endue.calendar.save", { calendar: "desk.calendar:cal-work" }),
    ).toEqual({ calendar: "Work", saved: 0 });
  });

  it("refuses an event the layer does not hold", async () => {
    const { host } = await mount({ handlers: disk({}), grants: [LAYER], items: [REVIEW] });
    await expect(
      host.command("endue.calendar.delete", { id: "system:desk.calendar/default#gone" }),
    ).rejects.toThrow(/no system calendar event/);
  });
});

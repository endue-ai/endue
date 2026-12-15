// What the calendar's answers show beside their results (ADR 0760): the events on screen they read
// or wrote, and one line in the desk's language. Events outside the span on screen have no place.
import { describe, expect, it } from "vitest";
import { ics } from "./fixtures";
import { disk, file, mount } from "./harness";

const A = file("~/Calendar/Work.ics");
const WORK = ics(
  [
    "UID:plan",
    "DTSTART;TZID=Asia/Seoul:20261102T100000",
    "DTEND;TZID=Asia/Seoul:20261102T110000",
    "SUMMARY:Planning",
  ],
  [
    "UID:sync",
    "DTSTART;TZID=Asia/Seoul:20261102T103000",
    "DTEND;TZID=Asia/Seoul:20261102T113000",
    "SUMMARY:Vendor sync",
  ],
  [
    "UID:later",
    "DTSTART;TZID=Asia/Seoul:20261210T090000",
    "DTEND;TZID=Asia/Seoul:20261210T100000",
    "SUMMARY:Review",
  ],
);

/** The calendar on Work.ics, showing the week of 2 November. */
async function week(language?: "ko") {
  const mounted = await mount({
    handlers: disk({ [A.path]: WORK }),
    ...(language ? { language } : {}),
  });
  await mounted.host.command("desk.files.visit", A);
  await mounted.host.command("endue.calendar.show", { date: "2026-11-02", view: "week" });
  return mounted;
}
/** Where occurrence `n` of the last state lies, as the recording view lays them out. */
const at = (n: number, kind: "read" | "write" = "read") => ({
  x: 60,
  y: 100 + n * 30,
  width: 200,
  height: 30,
  kind,
});

describe("what the calendar's answers show", () => {
  it("events marks the events on screen and says how many it found", async () => {
    const { host, view } = await week();
    const shown = view.last.occurrences.map((occ) => occ.id);
    const found = await host.answered("endue.calendar.events", {
      from: "2026-11-01",
      to: "2026-12-31",
    });
    expect(found.gist).toBe("3 events");
    expect(found.focus).toEqual({
      regions: [at(shown.indexOf("plan")), at(shown.indexOf("sync"))],
    });
    const none = await host.answered("endue.calendar.events", { from: "2027-01-01" });
    expect(none).toMatchObject({ gist: "No events" });
    expect(none.focus).toBeUndefined();
  });

  it("conflicts marks both events of each overlap", async () => {
    const { host, view } = await week();
    const shown = view.last.occurrences.map((occ) => occ.id);
    const found = await host.answered("endue.calendar.conflicts", { from: "2026-11-02" });
    expect(found.gist).toBe("1 conflict");
    expect(found.focus?.regions).toEqual(
      [shown.indexOf("plan"), shown.indexOf("sync")].sort().map((n) => at(n)),
    );
  });

  it("a write marks the event it wrote, and a delete says it went", async () => {
    const { host, view } = await week();
    const added = await host.answered("endue.calendar.add", {
      title: "Call with Jun",
      start: "2026-11-04T15:00",
      end: "2026-11-04T15:30",
    });
    const id = (added.result as { item: { id: string } }).item.id;
    const shown = view.last.occurrences.map((occ) => occ.id);
    expect(added.focus).toEqual({ regions: [at(shown.indexOf(id), "write")] });
    expect(added.gist).toBe("Added: Call with Jun");
    const changed = await host.answered("endue.calendar.update", {
      id,
      start: "2026-11-04T15:00",
      title: "Call with Jun and Mina",
    });
    expect(changed.gist).toBe("Changed: Call with Jun and Mina");
    expect(changed.focus?.regions[0]?.kind).toBe("write");
    const deleted = await host.answered("endue.calendar.delete", {
      id,
      start: "2026-11-04T15:00",
    });
    expect(deleted).toMatchObject({ gist: "Event deleted" });
    expect(deleted.focus).toBeUndefined();
  });

  it("says its line in the desk's language", async () => {
    const { host } = await week("ko");
    const found = await host.answered("endue.calendar.events", { from: "2026-11-02" });
    expect(found.gist).toBe("일정 2개");
  });
});

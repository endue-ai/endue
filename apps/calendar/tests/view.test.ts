// The view and the editor on the app's own index.html, in a small DOM: what each view draws, that
// file text only ever reaches it as text, the keys, and the editor's fields and checks.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { span } from "../ui/calendar/layout.js";
import { occurrences } from "../ui/calendar/model.js";
import type { CalendarState, EditorState } from "../ui/calendar.js";
import { createEditor } from "../ui/editor.js";
import { createView } from "../ui/view.js";
import { label } from "../ui/words.js";
import { documentOf, type El, FakeEvent, key } from "./dom";
import { at, ics, model } from "./fixtures";
import { say } from "./say";

const html = readFileSync(join(import.meta.dirname, "../ui/index.html"), "utf8");
const day = (iso: string) => Math.floor(Date.parse(`${iso}T00:00:00Z`) / 86_400_000);
const TODAY = day("2026-10-30");

const TEXT = ics(
  [
    "UID:a",
    "DTSTART;TZID=Asia/Seoul:20261030T090000",
    "DTEND;TZID=Asia/Seoul:20261030T100000",
    "SUMMARY:<img src=x onerror=alert(1)>",
    "LOCATION:Room 4",
  ],
  [
    "UID:b",
    "DTSTART;TZID=Asia/Seoul:20261030T093000",
    "DTEND;TZID=Asia/Seoul:20261030T110000",
    "SUMMARY:Overlap",
    "STATUS:TENTATIVE",
  ],
  ["UID:c", "DTSTART;VALUE=DATE:20261029", "DTEND;VALUE=DATE:20261031", "SUMMARY:Trip"],
  ...["d", "e", "f", "g", "h"].map((uid, i) => [
    `UID:${uid}`,
    `DTSTART;TZID=Asia/Seoul:2026103${1}T1${i}0000`,
    `SUMMARY:Busy ${uid}`,
  ]),
);

const state = (mode: CalendarState["mode"], extra: Partial<CalendarState> = {}): CalendarState => {
  const range = span(mode, TODAY, 0);
  const list = occurrences(
    model(TEXT),
    at("2026-09-01T00:00:00Z"),
    at("2026-12-31T00:00:00Z"),
  ).filter((o) => o.endWall > range.from * 86_400_000 && o.startWall < range.to * 86_400_000);
  return {
    calendar: {
      name: "Team",
      path: "~/Calendar/team.ics",
      modified: false,
      readOnly: false,
      problems: [],
    },
    mode,
    anchor: TODAY,
    today: TODAY,
    weekStart: 0,
    span: range,
    title: "October 2026",
    occurrences: list,
    now: TODAY * 86_400_000 + 10.5 * 3_600_000,
    dayStart: 8,
    locale: "en-US",
    ...extra,
  };
};

function setup() {
  const doc = documentOf(html);
  const actions = {
    previous: vi.fn(),
    next: vi.fn(),
    today: vi.fn(),
    show: vi.fn(),
    goto: vi.fn(),
    compose: vi.fn(),
    edit: vi.fn(),
    ask: vi.fn(),
  };
  const view = createView(doc as never, actions, say);
  const grid = doc.getElementById("grid") as El;
  return { doc, view, actions, grid };
}

describe("the view", () => {
  it("draws the month as a grid of six weeks, with file text only as text", () => {
    const { doc, view, grid } = setup();
    view.render(state("month"));
    expect(doc.getElementById("cal-title")?.textContent).toBe("October 2026");
    expect(doc.getElementById("cal-name")?.textContent).toBe("Team · ~/Calendar/team.ics");
    expect(grid.querySelector("table")?.getAttribute("role")).toBe("grid");
    expect(grid.querySelectorAll('[role="gridcell"]')).toHaveLength(42);
    const today = grid.querySelector(`[data-day="${TODAY}"]`);
    expect(today?.getAttribute("aria-current")).toBe("date");
    expect(today?.getAttribute("tabindex")).toBe("0");
    expect(today?.getAttribute("aria-label")).toBe("Friday, October 30, 3 events");
    const titles = today?.querySelectorAll("button.event").map((b) => b.textContent);
    expect(titles).toEqual(["Trip", "9:00 AM<img src=x onerror=alert(1)>", "9:30 AMOverlap"]);
    // The title is a text node, never markup.
    expect(grid.querySelector("img")).toBeNull();
    // Five events: three, then "+2 more" (four would all show: "+1 more" hides nothing).
    const saturday = grid.querySelector(`[data-day="${TODAY + 1}"]`);
    expect(saturday?.querySelectorAll("button.event")).toHaveLength(3);
    expect(saturday?.querySelector("button.more")?.textContent).toBe("+2 more");
    const modes = doc
      .querySelectorAll("button[data-mode]")
      .map((b) => [b.getAttribute("data-mode"), b.getAttribute("aria-checked")]);
    expect(modes).toEqual([
      ["month", "true"],
      ["week", "false"],
      ["day", "false"],
      ["agenda", "false"],
    ]);
  });

  it("moves between days with the arrow keys and adds an event with Enter", () => {
    const { view, grid, actions } = setup();
    view.render(state("month"));
    const today = grid.querySelector(`[data-day="${TODAY}"]`) as El;
    today.dispatchEvent(key("ArrowRight"));
    const next = grid.querySelector(`[data-day="${TODAY + 1}"]`);
    expect(next?.getAttribute("tabindex")).toBe("0");
    expect(today.getAttribute("tabindex")).toBe("-1");
    next?.dispatchEvent(key("Enter"));
    expect(actions.compose).toHaveBeenCalledWith({ day: TODAY + 1 });
    // Past the grid's last week, the view moves on.
    const last = grid.querySelector(`[data-day="${TODAY + 8}"]`) as El;
    last.dispatchEvent(key("ArrowDown"));
    expect(actions.goto).toHaveBeenCalledWith(TODAY + 15);
  });

  it("draws a week of columns: all-day row, overlapping blocks side by side, the time now", () => {
    const { view, grid, actions } = setup();
    view.render(state("week"));
    const columns = grid.querySelectorAll('[role="group"]');
    expect(columns).toHaveLength(14); // seven all-day cells and seven day columns
    const blocks = grid.querySelectorAll("button.block");
    const [first, second] = blocks;
    expect([
      first?.style.left,
      first?.style.width,
      second?.style.left,
      second?.style.width,
    ]).toEqual(["0%", "50%", "50%", "50%"]);
    expect(first?.style.top).toBe(`${(540 / 1440) * 100}%`);
    expect(grid.querySelectorAll("button.banner").map((b) => b.textContent)).toEqual([
      "Trip",
      "Trip",
    ]);
    expect(grid.querySelector(".now")?.style.top).toBe(`${(10.5 / 24) * 100}%`);
    first?.click();
    expect(actions.edit).toHaveBeenCalledWith("a");
  });

  it("a 30-minute block leads with its title, its time after it, in the week and the day", () => {
    const standup = occurrences(
      model(
        ics([
          "UID:s",
          "DTSTART;TZID=Asia/Seoul:20261030T090000",
          "DTEND;TZID=Asia/Seoul:20261030T093000",
          "SUMMARY:Daily standup",
        ]),
      ),
      at("2026-10-01T00:00:00Z"),
      at("2026-11-30T00:00:00Z"),
    );
    for (const mode of ["week", "day"] as const) {
      const { view, grid } = setup();
      view.render(state(mode, { occurrences: standup }));
      const block = grid.querySelector("button.block");
      // One line of room shows the title: it comes first, and the time follows where there is room.
      const parts = block?.children.map((c) => (typeof c === "string" ? c : c.className));
      expect(parts, mode).toEqual(["title", "when"]);
      expect(block?.textContent.replace(/\s/g, " ")).toBe("Daily standup9:00 AM – 9:30 AM");
      expect(block?.getAttribute("aria-label")?.replace(/\s/g, " ")).toBe(
        "Daily standup, 9:00 AM – 9:30 AM",
      );
    }
  });

  it("scrolls the timeline to the day's first hour with that hour's label in view", async () => {
    const { view, grid } = setup();
    view.render(state("day"));
    const scroll = grid.querySelector(".scroll") as El;
    scroll.scrollHeight = 24 * 48;
    await Promise.resolve();
    // A quarter of an hour above 8:00, so the label (drawn half above its line) is not cut.
    expect(scroll.scrollTop).toBe(7.75 * 48);
  });

  it("draws the agenda by day, and says when there is nothing", () => {
    const { view, grid } = setup();
    view.render(state("agenda"));
    expect(grid.querySelectorAll("h2").map((h) => h.textContent)).toEqual([
      "Friday, October 30",
      "Saturday, October 31",
    ]);
    const row = grid.querySelector("button.row");
    expect(row?.textContent).toBe("Oct 29 – Oct 30Trip");
    view.render(state("agenda", { occurrences: [] }));
    expect(grid.textContent).toBe("Nothing on the calendar for the next 30 days.");
  });

  it("keeps an event focused and the timeline scrolled on a same-view redraw", () => {
    const { doc, view, grid } = setup();
    view.render(state("week"));
    const event = grid.querySelector('button[data-id="a"]');
    const scroll = grid.querySelector(".scroll");
    if (!event || !scroll) throw new Error("missing event or timeline");
    event.focus();
    scroll.scrollTop = 320;
    view.render(state("week", { now: TODAY * 86_400_000 + 11 * 3_600_000 }));
    expect(doc.activeElement).toBe(grid.querySelector('button[data-id="a"]'));
    expect(grid.querySelector(".scroll")?.scrollTop).toBe(320);
  });

  it("says where events lie, cut where the hours scroll them away (ADR 0760)", () => {
    const { view, grid } = setup();
    view.render(state("week"));
    const boxes: Record<string, { x: number; y: number; width: number; height: number }> = {
      grid: { x: 0, y: 40, width: 700, height: 560 },
      scroll: { x: 0, y: 100, width: 700, height: 400 },
      a: { x: 100, y: 150, width: 50, height: 40 },
      b: { x: 150, y: 80, width: 50, height: 40 },
      c: { x: 100, y: 60, width: 90, height: 20 },
    };
    const place = vi
      .spyOn(Object.getPrototypeOf(grid) as El, "getBoundingClientRect")
      .mockImplementation(function (this: El) {
        const name =
          this.id || (this.className === "scroll" ? "scroll" : this.getAttribute("data-id"));
        return (boxes[name ?? ""] ?? { x: 0, y: 900, width: 1, height: 1 }) as never;
      });
    vi.stubGlobal("window", { innerWidth: 800, innerHeight: 600 });
    try {
      expect(view.where("read", ["a", "b", "c", "gone"])).toEqual({
        regions: [
          { x: 100, y: 150, width: 50, height: 40, kind: "read" },
          { x: 150, y: 100, width: 50, height: 20, kind: "read" },
          { x: 100, y: 60, width: 90, height: 20, kind: "read" },
          { x: 100, y: 60, width: 90, height: 20, kind: "read" },
        ],
      });
    } finally {
      place.mockRestore();
      vi.unstubAllGlobals();
    }
  });

  it("plain keys move and switch views; not in a field, and never chords", () => {
    const { doc, view, actions } = setup();
    view.render(state("month"));
    const body = doc.body;
    for (const k of ["t", "j", "k", "w", "c", "g"]) body.dispatchEvent(key(k));
    expect(actions.today).toHaveBeenCalledTimes(1);
    expect(actions.next).toHaveBeenCalledTimes(1);
    expect(actions.previous).toHaveBeenCalledTimes(1);
    expect(actions.show).toHaveBeenCalledWith("week");
    expect(actions.compose).toHaveBeenCalledTimes(1);
    expect(actions.ask).toHaveBeenCalledTimes(1);
    body.dispatchEvent(key("t", { metaKey: true }));
    doc.getElementById("title")?.dispatchEvent(key("t"));
    expect(actions.today).toHaveBeenCalledTimes(1);
  });

  it("with no calendar shows the ways in its `empty` action answers, and tells it at each draw", () => {
    const doc = documentOf(html);
    const ways = doc.createElement("section");
    ways.setAttribute("class", "cal-connect");
    const told: boolean[] = [];
    const view = createView(
      doc as never,
      {
        previous: vi.fn(),
        next: vi.fn(),
        today: vi.fn(),
        show: vi.fn(),
        goto: vi.fn(),
        compose: vi.fn(),
        edit: vi.fn(),
        ask: vi.fn(),
        empty: (empty: boolean) => {
          told.push(empty);
          return ways as never;
        },
      },
      say,
    );
    const grid = doc.getElementById("grid") as El;
    view.render(state("month", { calendar: null }));
    expect(grid.children).toEqual([ways]);
    expect(grid.querySelector(".desk-empty")).toBeNull();
    // Drawn again with nothing open: the same element, not another.
    view.render(state("week", { calendar: null }));
    expect(grid.children).toEqual([ways]);
    // Something opens: the grid is the calendar's again, and the ways are told so.
    view.render(state("month"));
    expect(grid.children).not.toContain(ways);
    expect(told).toEqual([true, true, false]);
    // It closes: the ways are back.
    view.render(state("month", { calendar: null }));
    expect(grid.children).toEqual([ways]);
  });

  it("with no calendar, says so, says what to do and turns the bar's buttons off", () => {
    const { doc, view, grid } = setup();
    view.render(state("month", { calendar: null }));
    expect(doc.getElementById("cal-title")?.textContent).toBe("No calendar open");
    expect(grid.querySelector(".desk-empty-title")?.textContent).toBe("No calendar open.");
    expect(grid.textContent).toBe("No calendar open.Open an .ics file, or run Open my calendar.");
    expect(doc.getElementById("cal-name")?.textContent).toBe("");
    expect(doc.getElementById("new")?.disabled).toBe(true);
    view.render(
      state("month", {
        calendar: {
          name: "x",
          path: "x.ics",
          modified: true,
          readOnly: false,
          problems: ["a", "b"],
        },
      }),
    );
    expect(doc.getElementById("cal-mark")?.hidden).toBe(false);
    expect(doc.getElementById("cal-problems")?.textContent).toBe(
      "2 things in this file could not be read",
    );
  });
});

describe("the editor", () => {
  const H = 3_600_000;
  const start = Date.parse("2026-10-30T09:00:00Z");
  const editing = (extra: Partial<EditorState["fields"]> = {}, recurring = false): EditorState => ({
    kind: "edit",
    recurring,
    zone: "Asia/Seoul",
    fields: {
      title: "Review",
      allDay: false,
      start,
      end: start + H,
      zone: "Asia/Seoul",
      location: "",
      description: "",
      rrule: null,
      reminder: 10,
      free: false,
      ...extra,
    },
  });
  const open = (s: EditorState) => {
    const doc = documentOf(html);
    const actions = { save: vi.fn(), remove: vi.fn(), close: vi.fn() };
    const editor = createEditor(doc as never, actions, { t: say, locale: () => "en-US" });
    label(doc as never, say);
    editor.open(s);
    const field = (name: string) => doc.querySelector(`[name="${name}"]`) as El;
    const submit = () => doc.querySelector('button[type="submit"]')?.click();
    return { doc, actions, editor, field, submit };
  };

  it("shows the fields and hands them back unchanged", () => {
    const { doc, field, submit, actions } = open(
      editing({ rrule: "FREQ=WEEKLY", reminder: 10 }, true),
    );
    expect(doc.getElementById("editor")?.open).toBe(true);
    expect(doc.getElementById("editor-title")?.textContent).toBe("Edit event");
    expect([field("startDate").value, field("startTime").value, field("endTime").value]).toEqual([
      "2026-10-30",
      "09:00",
      "10:00",
    ]);
    expect(field("repeat").value).toBe("weekly");
    expect(field("reminder").value).toBe("10");
    expect(doc.getElementById("editor-scope")?.hidden).toBe(false);
    submit();
    // The rule stays as written: FREQ=WEEKLY is not rewritten as FREQ=WEEKLY;BYDAY=FR.
    expect(actions.save).toHaveBeenCalledWith(
      expect.objectContaining({
        title: "Review",
        start,
        end: start + H,
        rrule: "FREQ=WEEKLY",
        reminder: 10,
      }),
      "one",
    );
  });

  it("keeps Save, Cancel, Delete and the series choice out of the part that scrolls", () => {
    const { doc } = open(editing({ rrule: "FREQ=WEEKLY" }, true));
    const fields = doc.querySelector(".desk-dialog-body") as El;
    const foot = doc.querySelector(".desk-dialog-foot") as El;
    for (const name of ["title", "allDay", "startDate", "endTime", "zone", "repeat", "free"])
      expect(fields.contains(doc.querySelector(`[name="${name}"]`)), name).toBe(true);
    for (const control of [
      doc.querySelector('button[type="submit"]'),
      doc.getElementById("editor-cancel"),
      doc.getElementById("editor-delete"),
      doc.getElementById("editor-scope"),
    ]) {
      expect(foot.contains(control)).toBe(true);
      expect(fields.contains(control)).toBe(false);
    }
  });

  it("an all-day event's end field shows its last day; the end it hands back is the day after", () => {
    const day0 = Date.parse("2026-10-29T00:00:00Z");
    const { field, submit, actions } = open(
      editing({ allDay: true, start: day0, end: day0 + 2 * 24 * H, zone: "", reminder: null }),
    );
    expect(field("endDate").value).toBe("2026-10-30");
    expect(field("startTime").hidden).toBe(true);
    submit();
    expect(actions.save).toHaveBeenCalledWith(
      expect.objectContaining({ allDay: true, start: day0, end: day0 + 2 * 24 * H, zone: "" }),
      "all",
    );
  });

  it("refuses an end before the start, an unknown zone and a rule that does not parse", () => {
    const { doc, field, submit, actions } = open(editing());
    field("endTime").value = "08:00";
    field("zone").value = "Mars/Base";
    field("repeat").value = "custom";
    field("rrule").value = "FREQ=OFTEN";
    submit();
    expect(actions.save).not.toHaveBeenCalled();
    expect(doc.getElementById("endDate-error")?.textContent).toBe(
      "The event ends before it starts.",
    );
    expect(doc.getElementById("zone-error")?.textContent).toBe("Mars/Base is not a time zone.");
    expect(doc.getElementById("rrule-error")?.textContent).toBe(
      "Not a repeat rule: FREQ=OFTEN is unknown.",
    );
    expect(field("zone").getAttribute("aria-invalid")).toBe("true");
    expect(field("zone").getAttribute("aria-describedby")).toBe("zone-error");
    // Written in again, the field is no longer in error.
    field("zone").dispatchEvent(new FakeEvent("input"));
    expect(field("zone").getAttribute("aria-invalid")).toBeNull();
    expect(doc.getElementById("zone-error")?.textContent).toBe("");
  });

  it("a preset follows the new start date; Delete and Cancel go to their actions", () => {
    const { doc, field, submit, actions } = open(editing({ rrule: "FREQ=WEEKLY;BYDAY=FR" }, true));
    field("startDate").value = "2026-11-02";
    field("endDate").value = "2026-11-02";
    field("startDate").dispatchEvent(new FakeEvent("change"));
    expect(field("repeat").value).toBe("weekly");
    (doc.querySelector('input[name="scope"][value="all"]') as El).checked = true;
    (doc.querySelector('input[name="scope"][value="one"]') as El).checked = false;
    submit();
    expect(actions.save).toHaveBeenCalledWith(
      expect.objectContaining({ rrule: "FREQ=WEEKLY;BYDAY=MO" }),
      "all",
    );
    doc.getElementById("editor-delete")?.click();
    expect(actions.remove).toHaveBeenCalledWith("all");
    // The fields changed: Cancel asks first, and keeping them is the focused answer (CT-07).
    doc.getElementById("editor-cancel")?.click();
    expect(actions.close).not.toHaveBeenCalled();
    const discard = doc.querySelector(".discard") as El;
    expect(discard.hidden).toBe(false);
    const [keep, drop] = [...discard.querySelectorAll("button")] as El[];
    expect(keep?.textContent).toBe(say("discard.keep"));
    keep?.click();
    expect(discard.hidden).toBe(true);
    expect(actions.close).not.toHaveBeenCalled();
    doc.getElementById("editor-cancel")?.click();
    drop?.click();
    expect(actions.close).toHaveBeenCalledOnce();
  });

  it("cancel_without_changes_closes_at_once", () => {
    const { doc, actions } = open(editing());
    doc.getElementById("editor-cancel")?.click();
    expect(actions.close).toHaveBeenCalledOnce();
    expect((doc.querySelector(".discard") as El).hidden).toBe(true);
  });
});

// The calendar speaks the desk's language and follows a change of it while open: the fixed words,
// the headings and names the page draws, and an editor that is open keeps what was typed.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { createEditor } from "../ui/editor.js";
import { createView } from "../ui/view.js";
import { label } from "../ui/words.js";
import { documentOf, type El, FakeEvent } from "./dom";
import { ics } from "./fixtures";
import { disk, file, type Mounted, mount } from "./harness";
import { sayIn } from "./say";

const html = readFileSync(join(import.meta.dirname, "../ui/index.html"), "utf8");
const A = file("~/Calendar/words.ics");
const TRIP = ics([
  "UID:a",
  "DTSTART;VALUE=DATE:20261030",
  "DTEND;VALUE=DATE:20261031",
  "SUMMARY:Trip",
  "STATUS:TENTATIVE",
]);

async function open(language: "en" | "ko" | "de") {
  const doc = documentOf(html);
  let mounted: Mounted | undefined;
  const t = (id: string, params?: Record<string, string | number>) =>
    mounted ? mounted.messages.t(id, params) : sayIn(language)(id, params);
  const view = createView(
    doc as never,
    {
      previous: () => {},
      next: () => {},
      today: () => {},
      show: () => {},
      goto: () => {},
      compose: () => {},
      edit: () => {},
      ask: () => {},
    },
    t,
  );
  mounted = await mount({
    language,
    handlers: disk({ [A.path]: TRIP }),
    view: { ...view, editor: () => {} },
  });
  label(doc as never, mounted.messages.t);
  mounted.messages.onChange(() => label(doc as never, mounted?.messages.t ?? t));
  await mounted.host.command("desk.files.visit", A);
  return { ...mounted, doc };
}

describe("the calendar's language", () => {
  it("draws the page in the desk's language and again when it changes", async () => {
    const m = await open("ko");
    const text = (id: string) => m.doc.getElementById(id)?.textContent;
    expect(text("today")).toBe(sayIn("ko")("nav.today"));
    expect(m.doc.getElementById("today")?.getAttribute("title")).toBe("오늘 (t)");
    expect(text("cal-title")).toBe("2026년 10월");
    const event = m.doc.querySelector("button.event") as El;
    expect(event.getAttribute("aria-label")).toContain(sayIn("ko")("event.tentative"));
    expect(event.getAttribute("aria-label")).toContain(sayIn("ko")("allDay"));
    expect(m.view.last.locale).toBe("ko");

    m.host.language("de");
    await m.settle();
    expect(text("today")).toBe(sayIn("de")("nav.today"));
    expect(text("cal-title")).toBe("Oktober 2026");
    expect(m.doc.getElementById("new")?.textContent).toBe(sayIn("de")("event.new"));
    const again = m.doc.querySelector("button.event") as El;
    expect(again.getAttribute("aria-label")).toContain(sayIn("de")("event.tentative"));
    m.app.dispose();
  });

  it("says a failure in the person's language and keeps English for the agent", async () => {
    const m = await open("ko");
    await expect(m.host.command("endue.calendar.goto", { date: "2026-02-31" })).rejects.toThrow(
      '"2026-02-31" is not a date; write it as 2026-11-03.',
    );
    expect(m.doc.getElementById("status")?.textContent).toBe(
      sayIn("ko")("error.notDate", { words: "2026-02-31" }),
    );
    m.app.dispose();
  });
});

describe("the editor's language", () => {
  it("words its choices again and keeps what was typed and chosen", () => {
    const doc = documentOf(html);
    let say = sayIn("en");
    const editor = createEditor(
      doc as never,
      { save: () => {}, remove: () => {}, close: () => {} },
      { t: (id, params) => say(id, params), locale: () => "en" },
    );
    label(doc as never, (id, params) => say(id, params));
    const start = Date.parse("2026-10-30T09:00:00Z");
    editor.open({
      kind: "new",
      fields: {
        title: "",
        allDay: false,
        start,
        end: start + 3_600_000,
        zone: "UTC",
        location: "",
        description: "",
        rrule: null,
        reminder: 10,
        free: false,
      },
      recurring: false,
      zone: "UTC",
    });
    const field = (name: string) => doc.querySelector(`[name="${name}"]`) as El;
    field("title").value = "Dinner";
    field("repeat").value = "weekly";
    field("reminder").value = "30";
    field("startDate").value = "not a date";
    doc.getElementById("editor")?.querySelector("form")?.dispatchEvent(new FakeEvent("submit"));
    expect(doc.getElementById("startDate-error")?.textContent).toBe(say("error.start"));

    say = sayIn("ko");
    editor.speak();
    expect(doc.getElementById("editor-title")?.textContent).toBe(say("event.new"));
    expect(field("title").value).toBe("Dinner");
    expect(field("repeat").value).toBe("weekly");
    expect(field("reminder").value).toBe("30");
    expect(doc.getElementById("startDate-error")?.textContent).toBe(say("error.start"));
    const options = [...field("reminder").querySelectorAll("option")].map((o) => o.textContent);
    expect(options).toContain(say("reminder.min30"));
  });
});

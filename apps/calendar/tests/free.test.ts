// The times an appointment is looked for in (ADR 0963): marked by the desk's command, drawn in the
// week and the day, the others fading once one is chosen, and the event made there coming in.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { createView } from "../ui/view.js";
import { documentOf, type El } from "./dom";
import { mount } from "./harness";
import { sayIn } from "./say";

const html = readFileSync(join(import.meta.dirname, "../ui/index.html"), "utf8");
const HOUR = 3_600_000;
// In Seoul, as the runtime sends them: UTC.
const evening = (day: number) => ({
  start: `2026-12-${day}T09:30:00Z`,
  end: `2026-12-${day}T12:00:00Z`,
});
const TIMES = [evening(29), evening(30), evening(31)];
const SEVEN = { start: "2026-12-30T10:00:00Z", end: "2026-12-30T12:00:00Z" };
const wall = (text: string) => Date.parse(text) + 9 * HOUR;

async function week() {
  const doc = documentOf(html);
  const view = createView(doc as never, {} as never, sayIn("ko"));
  const calls = { render: view.render, status: vi.fn(), focus: () => {}, editor: () => {} };
  const app = await mount({
    grants: [
      { permission: "data:read", kinds: ["event"], sources: ["desk.calendar"] },
      { permission: "cmd:invoke", ids: ["*"] },
    ],
    items: [event("dentist", "치과", "2026-12-28T09:00:00Z", "2026-12-28T11:00:00Z")],
    now: Date.parse("2026-12-24T05:10:00Z"),
    language: "ko",
    view: calls,
  });
  await app.host.command("endue.calendar.show", { date: "2026-12-29", view: "week" });
  await app.settle();
  const slots = () => doc.getElementById("grid")?.querySelectorAll(".slot") as unknown as El[];
  const free = async (args: unknown) => {
    const answer = await app.host.command("endue.calendar.free", args);
    await app.settle();
    return answer;
  };
  return { ...app, doc, slots, free };
}

const event = (id: string, title: string, start: string, end: string) =>
  ({
    id,
    source: { connector: "desk.calendar", instance: "default" },
    kind: "event",
    title,
    updatedAt: "2026-12-20T00:00:00Z",
    start,
    end,
    calendar: "집",
    raw: { calendarId: "home", color: "#34c759" },
  }) as never;

describe("free times", () => {
  it("show as dashed places at their hours, the others left behind once one is chosen", async () => {
    const { free, slots, view, clock } = await week();
    await free({ times: TIMES });
    expect(slots().map((s) => [s.className, s.textContent])).toEqual([
      ["slot", "비어 있음"],
      ["slot", "비어 있음"],
      ["slot", "비어 있음"],
    ]);
    expect(slots()[0]?.style.top).toBe(`${(18.5 / 24) * 100}%`);
    expect(slots()[0]?.style.height).toBe(`${(2.5 / 24) * 100}%`);
    // The days open above them, not at eight in the morning.
    expect(view.last.reveal?.hour).toBe(16);

    clock.now += 5000;
    await free({ times: TIMES, chosen: SEVEN });
    expect(slots().map((s) => s.className)).toEqual(["slot left", "slot", "slot left"]);
    // The chosen one does not come in again.
    expect(slots()[1]?.style["--shown"]).toBe("-5000ms");
    expect(slots()[0]?.style["--shown"]).toBe("0ms");

    await free({ times: [] });
    expect(slots().map((s) => s.className)).toEqual(["slot gone", "slot gone", "slot gone"]);
    clock.now += 401;
    await free({ times: [] });
    expect(slots()).toEqual([]);
    // Nothing scrolls back while the event comes in.
    expect(view.last.reveal?.hour).toBe(16);
  });

  it("let the event made at the chosen time come in, and no other", async () => {
    const { free, host, view, settle, clock, doc } = await week();
    const { start, end } = SEVEN;
    host.upsert(event("there", "회식", start, end));
    await settle();
    await free({ times: TIMES, chosen: SEVEN });
    expect(view.last.made).toBeUndefined();
    await free({ times: [] });
    clock.now += 60_000;
    host.upsert({
      ...(event("new", "지민과 저녁", start, end) as object),
      location: "성수",
    } as never);
    await settle();
    const made = view.last.occurrences.find((o) => o.id === view.last.made?.id);
    expect(made?.title).toBe("지민과 저녁");
    const block = doc.getElementById("grid")?.querySelectorAll(".made") as unknown as El[];
    expect(block).toHaveLength(1);
    // What, when and where; an event that names no place shows none.
    expect(block[0]?.textContent).toBe("지민과 저녁오후 7:00 – 오후 9:00성수");
    expect(doc.getElementById("grid")?.querySelectorAll(".where")).toHaveLength(1);
    clock.now += 2000;
    host.upsert(event("later", "산책", "2026-12-31T01:00:00Z", "2026-12-31T02:00:00Z"));
    await settle();
    expect(view.last.made).toBeUndefined();
  });

  it("are asked for anew as new ones, and keep still when they are the same", async () => {
    const { free, slots, clock, view } = await week();
    await free({ times: TIMES });
    clock.now += 1000;
    await free({ times: TIMES });
    expect(slots()[0]?.style["--shown"]).toBe("-1000ms");
    const key = view.last.reveal?.key;
    await free({ times: [evening(28)] });
    expect(slots()).toHaveLength(1);
    expect(slots()[0]?.style["--shown"]).toBe("0ms");
    expect(view.last.reveal?.key).not.toBe(key);
    // Taken away and shown again before they were gone.
    await free({ times: [] });
    clock.now += 100;
    await free({ times: [evening(28)] });
    expect(slots().map((s) => s.className)).toEqual(["slot"]);
  });

  it("past midnight show on both days, and only where the view shows them", async () => {
    const { free, slots, host, settle } = await week();
    await free({ times: [{ start: "2026-12-30T14:00:00Z", end: "2026-12-30T16:00:00Z" }] });
    expect(slots().map((s) => [s.style.top, s.style.height])).toEqual([
      [`${(23 / 24) * 100}%`, `${(1 / 24) * 100}%`],
      ["0%", `${(1 / 24) * 100}%`],
    ]);
    await host.command("endue.calendar.month", {});
    await settle();
    expect(slots()).toEqual([]);
  });

  it("are refused when they are no times", async () => {
    const { free, slots } = await week();
    for (const args of [
      undefined,
      { times: "evening" },
      { times: [{ start: "2026-12-30T12:00:00Z", end: "2026-12-30T10:00:00Z" }] },
      { times: [{ start: "soon", end: "later" }] },
      { times: Array.from({ length: 32 }, () => evening(30)) },
    ])
      await expect(free(args)).rejects.toThrow();
    expect(slots()).toEqual([]);
    expect(wall(SEVEN.start) % (24 * HOUR)).toBe(19 * HOUR);
  });
});

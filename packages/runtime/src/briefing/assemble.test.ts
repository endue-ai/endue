// What Eris says and shows in her briefing, from what the computer has (ADR 0626, #1274).
import type { EventItem, MessageItem } from "@endue-ai/bridge";
import { describe, expect, it } from "vitest";
import { assemble } from "./assemble";
import type { Facts, Part } from "./types";

const at = (hour: number, minute = 0, day = 14) => new Date(2026, 11, day, hour, minute).getTime();
const iso = (ms: number) => new Date(ms).toISOString();
const SOURCE = { connector: "desk.calendar", instance: "default" };

const event = (id: string, title: string, start: number, end = start + 3600_000): EventItem => ({
  id,
  source: SOURCE,
  kind: "event",
  title,
  updatedAt: iso(at(0)),
  start: iso(start),
  end: iso(end),
});
const mail: MessageItem = {
  id: "m-1",
  source: { connector: "acme.imap", instance: "work" },
  kind: "message",
  title: "Contract draft",
  updatedAt: iso(at(6)),
  from: { name: "Mina Park", email: "mina@example.com" },
  receivedAt: iso(at(6)),
  unread: true,
  raw: { flagged: true },
};
const all = () => true;

const morning = (over: Partial<Facts> = {}): Facts => ({
  kind: "morning",
  now: at(7, 5),
  lang: "en",
  greeting: "Good morning.",
  weather: { place: "Seoul", now: 3, high: 8, low: -1, sky: "clear" },
  events: [
    event("e-1", "Stand-up", at(10)),
    event("e-2", "Lunch with Jun", at(12, 30)),
    event("e-3", "Design review", at(15)),
  ],
  mail: [mail],
  ended: [
    { name: "Fix the flaky tests", state: "done", at: at(2) },
    { name: "Nightly build", state: "failed", at: at(4) },
  ],
  waiting: [{ id: "input:h-1", kind: "input", name: "Mira" }],
  tonight: [],
  running: [],
  ...over,
});

describe("the briefing's words", () => {
  it("the morning briefing says the weather, the day's schedule, the night's runs, important mail and what waits, in at most six sentences", () => {
    const b = assemble(morning(), all);
    expect(b.kind).toBe("morning");
    expect(b.sentences.length).toBeLessThanOrEqual(6);
    expect(b.sentences[0]).toBe("Good morning.");
    expect(b.speech).toBe(b.sentences.join(" "));
    expect(b.speech).toContain("Seoul");
    expect(b.speech).toMatch(/3°.*8°.*-1°/u);
    expect(b.speech).toContain("3 events");
    expect(b.speech).toContain("Stand-up");
    expect(b.speech).toMatch(/1 run finished.*1 failed/u);
    expect(b.speech).toContain("Mina Park");
    expect(b.speech).toContain("Mira needs your answer");
    expect(b.rows.map((r) => r.part)).toEqual([
      "weather",
      "schedule",
      "overnight",
      "mail",
      "waiting",
    ]);
    for (const row of b.rows) {
      expect(row.label).not.toBe("");
      expect(row.entries.length).toBeLessThanOrEqual(3);
    }
    expect(b.rows[1]?.entries).toHaveLength(3);
    expect(b.rows[1]?.entries[0]).toContain("Stand-up");
    expect(b.title).not.toBe("");
    // In Korean, the profile's greeting opens it all the same.
    const ko = assemble(morning({ lang: "ko", greeting: "좋은 아침이에요." }), all);
    expect(ko.sentences[0]).toBe("좋은 아침이에요.");
    expect(ko.speech).toContain("일정");
  });

  it("an empty day is one short line", () => {
    const b = assemble(
      morning({ greeting: "", weather: "unset", events: [], mail: [], ended: [], waiting: [] }),
      all,
    );
    expect(b.sentences).toHaveLength(2);
    expect(b.sentences[1]).toMatch(/nothing/iu);
  });

  it("without the network the weather line says so", () => {
    expect(assemble(morning({ weather: "offline" }), all).speech).toMatch(/network/iu);
    const unset = assemble(morning({ weather: "unset" }), all);
    expect(unset.speech).not.toMatch(/weather|°/iu);
    expect(unset.rows.find((r) => r.part === "weather")?.line).toMatch(/Settings/u);
  });

  it("the evening wrap-up says what was done, what is left and what runs overnight", () => {
    const b = assemble(
      {
        kind: "evening",
        now: at(18, 10),
        lang: "en",
        greeting: "",
        weather: { place: "Seoul", high: 5, low: -2, sky: "rain" },
        events: [
          event("e-1", "Stand-up", at(10)),
          event("e-2", "Design review", at(15)),
          event("e-4", "Planning", at(9, 30, 15)),
        ],
        mail: [mail],
        ended: [
          { name: "Fix the flaky tests", state: "done", at: at(11) },
          { name: "Write the release notes", state: "done", at: at(14) },
          { name: "Sort the inbox", state: "done", at: at(16) },
        ],
        waiting: [
          { id: "input:h-1", kind: "input", name: "Mira" },
          { id: "failed:r-2", kind: "failed", name: "Weekly report" },
        ],
        tonight: [{ name: "Backup", at: at(2, 0, 15) }],
        running: ["Refactor the parser"],
      },
      all,
    );
    expect(b.kind).toBe("evening");
    expect(b.sentences.length).toBeLessThanOrEqual(6);
    expect(b.speech).toContain("3 runs");
    expect(b.speech).toContain("2 events");
    expect(b.speech).toContain("Planning");
    expect(b.speech).toMatch(/2 things.*1 important/u);
    expect(b.speech).toContain("Backup");
    expect(b.speech).toContain("Refactor the parser");
    expect(b.speech).toMatch(/tomorrow/iu);
    expect(b.speech).toMatch(/rain/iu);
    expect(b.rows.map((r) => r.part)).toContain("tonight");
  });

  it("a part switched off is left out of the speech and the card", () => {
    const off = new Set<Part>(["mail", "weather"]);
    const b = assemble(morning(), (part) => !off.has(part));
    expect(b.speech).not.toContain("Mina Park");
    expect(b.speech).not.toContain("Seoul");
    expect(b.rows.map((r) => r.part)).toEqual(["schedule", "overnight", "waiting"]);
  });

  it("on speakers the speech names no event or sender (ADR 0629)", () => {
    const b = assemble(morning(), all);
    expect(b.quiet).not.toContain("Stand-up");
    expect(b.quiet).not.toContain("Mina Park");
    expect(b.quiet).not.toContain("Contract draft");
    expect(b.quiet).toContain("3 events");
    expect(b.quiet).toContain("10:00");
    expect(b.quiet).toContain("1 important mail");
    expect(b.quiet).toContain("Seoul");
    // The card keeps the names.
    const rows = b.rows.flatMap((r) => [r.line, ...r.entries]).join(" ");
    expect(rows).toContain("Stand-up");
    expect(rows).toContain("Mina Park");
    // A day with nothing private says the same either way.
    const plain = assemble(morning({ events: [], mail: [] }), all);
    expect(plain.quiet).toBe(plain.speech);
  });
});

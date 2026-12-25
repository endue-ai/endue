// Sizes, durations and times in the page's language.
import { describe, expect, it } from "vitest";
import { ago, bytes, clock, dayOf, duration } from "../ui/format.js";
import { say, speak } from "./words";

const NOW = new Date(2026, 11, 8, 15, 5, 9).getTime();
const past = (seconds: number) => NOW - seconds * 1000;
const DAY = 86_400;

describe("numbers and times", () => {
  it("read as English", () => {
    speak();
    expect([-1, 999, 1234, 56_789, 678_900, 5_000_000].map(bytes)).toEqual([
      ...["—", "999 B", "1.23 KB", "56.8 KB", "679 KB", "5.00 MB"],
    ]);
    expect([-1, 0.456, 12.6, 1234, 12_345, 125_000].map(duration)).toEqual([
      ...["—", "0.46 ms", "13 ms", "1.23 s", "12.3 s", "2 min 5 s"],
    ]);
    expect([5, 45, 300, 3 * 3600, DAY, 4 * DAY].map((s) => ago(past(s), NOW))).toEqual([
      say("time.now"),
      say("time.seconds", { count: 45 }),
      say("time.minutes", { count: 5 }),
      say("time.hours", { count: 3 }),
      "yesterday",
      "4 days ago",
    ]);
    expect([0, DAY, 2 * DAY].map((s) => dayOf(past(s), NOW))).toEqual([
      ...["Today", "Yesterday", "Sun, Dec 6"],
    ]);
    expect([clock(NOW), clock(NOW, true)]).toEqual(["03:05 PM", "03:05:09 PM"]);
  });

  it("follow the language", () => {
    speak("de");
    expect(bytes(1234)).toBe("1,23 KB");
    expect(duration(12_345)).toBe("12,3 s");
    expect(dayOf(past(DAY), NOW)).toBe("Gestern");
    expect(ago(past(4 * DAY), NOW)).toBe("vor 4 Tagen");
    expect(clock(NOW)).toBe("15:05");
    speak("ko");
    expect(dayOf(NOW, NOW)).toBe("오늘");
    expect(ago(past(DAY), NOW)).toBe("어제");
  });
});

// Back at the desk (ADR 0812): her card's words for what happened while the desk was away.
import { describe, expect, it } from "vitest";
import { againLine, type BackFacts, backWords, MOST } from "./back-words";

const NOW = Date.parse("2026-12-19T09:02:00");
const none: BackFacts = { windows: 3, ended: [], stopped: [] };

describe("her card when the desk is back", () => {
  it("is not shown for windows alone, or for today's event alone", () => {
    expect(backWords("en", none, NOW)).toBeNull();
    expect(
      backWords("en", { ...none, next: { title: "Standup", start: NOW + 40 * 60_000 } }, NOW),
    ).toBeNull();
  });

  it("tells what ended, what was cut short and what comes today, and offers to go on", () => {
    const words = backWords(
      "en",
      {
        windows: 3,
        ended: [{ title: "Fix the tests", failed: false }],
        cut: { turnId: "t1", asked: "Summarise the report", done: ["Read the report"] },
        stopped: [],
        next: { title: "Standup", start: NOW + 58 * 60_000 },
      },
      NOW,
    );
    expect(words?.title).toBe("Welcome back");
    expect(words?.lines).toEqual([
      "Your windows are open as you left them: 3.",
      "**Done** Fix the tests",
      "**Stopped** “Summarise the report”, after Read the report",
      expect.stringMatching(/^\*\*Today\*\* .*10:00.* Standup · in 58 min$/u),
    ]);
    expect(words?.say).toBe(
      "“Summarise the report” stopped partway. Say “continue” and I'll pick it up where it stopped.",
    );
    expect(words?.resumable).toBe(true);
  });

  it("names a new version in its title and in her line", () => {
    const words = backWords("ko", { ...none, updated: "0.8.0" }, NOW);
    expect(words?.title).toBe("0.8.0로 업데이트했어요");
    expect(words?.say).toBe("0.8.0로 업데이트했어요.");
    expect(words?.resumable).toBe(false);
  });

  it("keeps each kind short", () => {
    const many = Array.from({ length: 6 }, (_, i) => `Task ${i} ${"x".repeat(80)}`);
    const words = backWords("en", { ...none, windows: 0, stopped: many }, NOW);
    expect(words?.lines).toHaveLength(MOST);
    expect(words?.lines[0]?.length).toBeLessThan(80);
    expect(words?.lines[0]?.endsWith("…")).toBe(true);
  });

  it("leaves out an event that has begun", () => {
    const words = backWords(
      "en",
      { ...none, updated: "0.8.0", next: { title: "Standup", start: NOW - 60_000 } },
      NOW,
    );
    expect(words?.lines.some((line) => line.includes("Standup"))).toBe(false);
  });
});

describe("what she runs on continue", () => {
  it("is the request with what was already done, in the desk's language", () => {
    const cut = { turnId: "t1", asked: "보고서 요약", done: ["보고서 읽기", "표 만들기"] };
    expect(againLine("ko", cut)).toBe(
      "“보고서 요약”을(를) 멈춘 곳부터 이어서 해 줘. 이미 한 것: 보고서 읽기, 표 만들기.",
    );
    expect(againLine("en", { ...cut, asked: "Plan my week", done: [] })).toBe(
      "Do “Plan my week” from the start; the restart stopped it before it began.",
    );
  });
});

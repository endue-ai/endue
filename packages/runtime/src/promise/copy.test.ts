// #1315 (JV-18): how she names a length, a time and a promise.
import { describe, expect, it } from "vitest";
import { dueLine, labelOf, lengthText, whenText } from "./copy";
import type { Pledge } from "./types";

const NOW = new Date(2026, 11, 14, 14, 0).getTime();
const pledge = (over: Partial<Pledge>): Pledge => ({
  id: "p1",
  kind: "reminder",
  about: "",
  lang: "ko",
  made: NOW,
  state: "waiting",
  ...over,
});

describe("her words for promises", () => {
  it("names lengths in each language, seconds only under ten minutes", () => {
    expect(lengthText("ko", 90 * 60_000)).toBe("1시간 30분");
    expect(lengthText("ko", 260_000)).toBe("4분 20초");
    expect(lengthText("ja", 90 * 60_000)).toBe("1時間30分");
    expect(lengthText("en", 61_000)).toBe("1 minute 1 second");
    expect(lengthText("en", 2 * 3_600_000 + 5 * 60_000 + 9_000)).toBe("2 hours 5 minutes");
    expect(lengthText("fr", 0)).toBe("0 seconde");
  });

  it("names a time today, tomorrow or on a date", () => {
    expect(whenText("ko", NOW + 3_600_000, NOW)).toBe("오후 3:00");
    expect(whenText("ko", NOW + 20 * 3_600_000, NOW)).toBe("내일 오전 10:00");
    expect(whenText("en", NOW + 3_600_000, NOW)).toBe("at 3:00 PM");
  });

  it("says a due promise from what it is about, or its own line", () => {
    expect(dueLine(pledge({ about: "빨래 꺼내라고" }))).toBe("빨래 꺼내라고 하셨던 시간이에요.");
    expect(dueLine(pledge({ about: "회의 준비" }))).toBe("말씀하신 시간이에요: 회의 준비.");
    expect(dueLine(pledge({}))).toBe("말씀하신 시간이에요.");
    expect(dueLine(pledge({ on: "meeting-end", about: "자료 보내기" }))).toBe(
      "회의가 끝났네요. 말씀하신 거예요: 자료 보내기.",
    );
    expect(dueLine(pledge({ say: "3시예요. 엄마한테 전화하실 시간이에요." }))).toBe(
      "3시예요. 엄마한테 전화하실 시간이에요.",
    );
    expect(dueLine(pledge({ kind: "timer", length: 300_000, about: "라면" }))).toBe(
      "라면, 5분 타이머가 끝났어요.",
    );
    expect(dueLine(pledge({ on: "back", about: "물 마시라고" }))).toBe(
      "다시 오셨네요. 물 마시라고 하셨어요.",
    );
    expect(labelOf(pledge({ on: "run-end" }), NOW)).toBe("작업이 끝나면");
  });
});

import { describe, expect, it } from "vitest";
import { lengthOf, numberOf, whenOf } from "./when";

const TIMES = { morning: "07:30", evening: "18:00" };
/** 2026-12-14 (a Monday) at h:m, local time. */
const at = (h: number, m = 0, day = 14) => new Date(2026, 11, day, h, m).getTime();
const MIN = 60_000;

describe("when a promise is due", () => {
  it("reads relative times", () => {
    const now = at(14, 5);
    expect(whenOf("10분 뒤에 알려줘", now, TIMES)).toMatchObject({
      at: now + 10 * MIN,
      relative: true,
    });
    expect(whenOf("1시간 반 후에 말해줘", now, TIMES)?.at).toBe(now + 90 * MIN);
    expect(whenOf("1시간 30분 뒤", now, TIMES)?.at).toBe(now + 90 * MIN);
    expect(whenOf("삼십 분 있다가", now, TIMES)?.at).toBe(now + 30 * MIN);
    expect(whenOf("30초 뒤에", now, TIMES)?.at).toBe(now + 30_000);
    expect(whenOf("remind me in 10 minutes", now, TIMES)?.at).toBe(now + 10 * MIN);
    expect(whenOf("in an hour and a half", now, TIMES)?.at).toBe(now + 90 * MIN);
    expect(whenOf("in half an hour", now, TIMES)?.at).toBe(now + 30 * MIN);
    expect(whenOf("10분 뒤에", now, TIMES)?.span).toBe("10분 뒤에");
  });

  it("reads a clock time as the next one that makes sense", () => {
    expect(whenOf("3시에 전화하라고 해줘", at(14), TIMES)?.at).toBe(at(15));
    expect(whenOf("3시에 전화하라고 해줘", at(16), TIMES)?.at).toBe(at(15, 0, 15));
    expect(whenOf("9시에 알려줘", at(14), TIMES)?.at).toBe(at(21));
    expect(whenOf("9시에 알려줘", at(8), TIMES)?.at).toBe(at(9));
    expect(whenOf("오전 7시에 깨워줘", at(22), TIMES)?.at).toBe(at(7, 0, 15));
    expect(whenOf("오후 3시 반에", at(9), TIMES)?.at).toBe(at(15, 30));
    expect(whenOf("내일 9시에", at(9), TIMES)?.at).toBe(at(9, 0, 15));
    expect(whenOf("세 시에", at(10), TIMES)?.at).toBe(at(15));
    expect(whenOf("15:20에", at(10), TIMES)?.at).toBe(at(15, 20));
    expect(whenOf("remind me at 3pm", at(10), TIMES)?.at).toBe(at(15));
    expect(whenOf("at 7:30 am", at(10), TIMES)?.at).toBe(at(7, 30, 15));
    expect(whenOf("tomorrow at 9", at(10), TIMES)?.at).toBe(at(9, 0, 15));
    // "오시면" is not five o'clock.
    expect(whenOf("돌아오시면 말해줘", at(10), TIMES)).toBeUndefined();
  });

  it("reads tomorrow morning and this evening by the briefing's times", () => {
    expect(whenOf("내일 아침에 다시 물어봐", at(22), TIMES)?.at).toBe(at(7, 30, 15));
    expect(whenOf("오늘 저녁에 알려줘", at(10), TIMES)?.at).toBe(at(18));
    expect(whenOf("this evening", at(10), TIMES)?.at).toBe(at(18));
    expect(whenOf("tomorrow morning", at(10), TIMES)?.at).toBe(at(7, 30, 15));
    // Past this evening, "저녁에" is tomorrow's.
    expect(whenOf("저녁에 알려줘", at(19), TIMES)?.at).toBe(at(18, 0, 15));
  });

  it("says no time where there is none", () => {
    expect(whenOf("오늘 날씨 어때", at(10), TIMES)).toBeUndefined();
    expect(whenOf("이분한테 메일 보내줘", at(10), TIMES)).toBeUndefined();
  });

  it("reads lengths and numbers on their own", () => {
    expect(lengthOf("5분 타이머")?.ms).toBe(5 * MIN);
    expect(lengthOf("set a timer for 90 seconds")?.ms).toBe(90_000);
    expect(lengthOf("10분 미뤄")?.ms).toBe(10 * MIN);
    expect(numberOf("이십오")).toBe(25);
    expect(numberOf("열두")).toBe(12);
    expect(numberOf("twenty")).toBe(20);
  });
});

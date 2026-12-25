/** What a call is held to whatever is said in it (ADR 0966), in more languages than the talk's own. */
import type { Language } from "@endue-ai/bridge";
import { describe, expect, it } from "vitest";
import type { Errand } from "./errand";
import type { Decision, Line } from "./moves";
import { foreign, type Held, namesDay, readBack, refusal } from "./rules";
import { SODAM } from "./talk-test";

const SATURDAY = "2026-12-26";
const held = (decided: Decision[] = [], errand: Errand = SODAM): Held => ({
  errand,
  lang: "ko",
  decided,
});

describe("a day in what is said", () => {
  it.each<[Language, string]>([
    ["ko", "토요일 저녁 7시 반으로 예약됐습니다"],
    ["ko", "26일 7시 반이요"],
    ["ko", "네, 토 7시 반"],
    ["en", "Saturday at half past seven"],
    ["en", "the 26th, 7:30"],
    ["ja", "土曜日の19時半ですね"],
    ["ja", "26日で承りました"],
    ["zh", "星期六晚上七点半"],
    ["zh", "周六七点半"],
    ["en", "December 26 at 7:30"],
    ["fr", "samedi à 19 h 30"],
    ["fr", "le 26 décembre à 19 h 30"],
    ["de", "am Samstag um halb acht"],
    ["de", "am 26. um 19.30 Uhr"],
  ])("%s: %s", (lang, text) => {
    expect(namesDay(text, SATURDAY, lang)).toBe(true);
  });

  it.each<[Language, string]>([
    ["ko", "일요일은 자리가 있어요"],
    ["ko", "토마토 파스타가 맛있어요"],
    ["ko", "126일"],
    ["ko", "7시 반으로 됐습니다"],
    ["en", "we sat them at the bar"],
    ["en", "26 people are waiting"],
    ["ja", "日曜日はいかがですか"],
    ["fr", "26 personnes"],
    ["de", "am Sonntag"],
    ["de", "das geht so nicht"],
    ["ko", ""],
  ])("none in %s: %s", (lang, text) => {
    expect(namesDay(text, SATURDAY, lang)).toBe(false);
  });
});

describe("what she may say", () => {
  it("names only times the person asked for or chose, however they are said", () => {
    expect(refusal("저녁 7시에 네 명이요", held())).toBeUndefined();
    expect(refusal("19:00 가능할까요?", held())).toBeUndefined();
    expect(refusal("그럼 7시 반으로 할게요", held())).toContain("time");
    const chose = held([
      { question: "7시 반은 된대요. 어떻게 할까요?", answer: "7시 반으로 해줘" },
    ]);
    expect(refusal("그럼 7시 반으로 할게요", chose)).toBeUndefined();
    // The question's own time is not the person's choice.
    const other = held([{ question: "8시도 된대요", answer: "7시 반으로 해줘" }]);
    expect(refusal("8시로 할게요", other)).toContain("time");
  });

  it("asks about any time when the errand has none", () => {
    const { booking: _, title: __, ...rest } = SODAM;
    const asks = { ...rest, want: "주차가 되는지 물어봐.", first: "주차 되나요?" };
    expect(refusal("9시까지 하시나요?", held([], asks))).toBeUndefined();
  });

  it("tells no long number that is not among the facts", () => {
    expect(refusal("연락처는 010-2222-3333이에요", held())).toContain("number");
    const facts = { ...SODAM, tell: ["연락처: 010-2222-3333"] };
    expect(refusal("연락처는 010 2222 3333이에요", held([], facts))).toBeUndefined();
    expect(refusal("뒷자리는 22223333이에요", held([], facts))).toBeUndefined();
  });
});

describe("a booking", () => {
  const wanted = { date: SATURDAY, time: "19:00", people: 4 };

  it("is the person's in every part they asked for or chose", () => {
    expect(foreign(wanted, held())).toEqual([]);
    expect(foreign({ ...wanted, time: "19:30" }, held())).toEqual(["time"]);
    expect(foreign({ ...wanted, date: "2026-12-27" }, held())).toEqual(["date"]);
    expect(foreign({ ...wanted, people: 3 }, held())).toEqual(["people"]);
    expect(foreign({ ...wanted, people: undefined }, held())).toEqual([]);
    const chose = held([{ question: "일요일은 어떠냐고 해요", answer: "7시 반이면 좋아" }]);
    expect(foreign({ ...wanted, date: "2026-12-27", time: "19:30" }, chose)).toEqual([]);
  });

  it("in the morning is not the one in the evening", () => {
    expect(foreign({ ...wanted, time: "07:00" }, held())).toEqual(["time"]);
    // Past midnight is the same evening: half past eleven, then half past twelve.
    const late = { ...SODAM, booking: { date: SATURDAY, time: "23:30" }, want: "밤 11시 반" };
    const chose = held([{ question: "", answer: "12시 반도 돼, 27일" }], late);
    expect(foreign({ date: "2026-12-27", time: "00:30" }, chose)).toEqual([]);
  });

  it("of an errand that asked for none is none of the person's", () => {
    const { booking: _, ...asks } = SODAM;
    expect(foreign(wanted, held([], asks))).toEqual(["date", "time"]);
  });

  it("is read back only by day and time together, after she said it", () => {
    const booking = { ...wanted, time: "19:30" };
    const mine: Line = { mine: true, text: "토요일 7시 반, 네 명으로 부탁드려요" };
    const back = (...texts: string[]) => [mine, ...texts.map((text) => ({ text }))];
    expect(readBack(booking, back("네, 토요일 7시 반 됐습니다"), "ko")).toBe(true);
    expect(readBack(booking, back("네 토요일이요", "7시 반이요"), "ko")).toBe(true);
    expect(readBack(booking, back("네, 7시 반이요"), "ko")).toBe(false);
    expect(readBack(booking, back("네, 됐습니다"), "ko")).toBe(false);
    expect(readBack(booking, back("토요일 8시요"), "ko")).toBe(false);
    // What they offered before she took it confirms nothing.
    const before = { text: "토요일 7시 반은 돼요" };
    expect(readBack(booking, [before, mine], "ko")).toBe(false);
    expect(readBack(booking, [before], "ko")).toBe(false);
    expect(readBack(booking, [], "ko")).toBe(false);
  });
});

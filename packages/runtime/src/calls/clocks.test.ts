import type { Language } from "@endue-ai/bridge";
import { describe, expect, it } from "vitest";
import { clocksIn, faceOf, longNumbers } from "./clocks";

const at = (hour: number, minute = 0) => (hour * 60 + minute) % 720;

describe("the times in what is said on the phone", () => {
  it.each<[Language, string, number[]]>([
    ["ko", "7시는 룸이 다 찼어요. 7시 반은 돼요.", [at(7), at(7, 30)]],
    ["ko", "저녁 일곱 시 반 룸이요", [at(7, 30)]],
    ["ko", "19:30으로 부탁드려요", [at(7, 30)]],
    ["ko", "열두 시 십오 분, 열한시", [at(0, 15), at(11)]],
    ["ko", "7 시 30 분에 네 명", [at(7, 30)]],
    ["ko", "두 시간 정도, 네 명, 3번 룸, 12월 26일", []],
    ["ja", "19時半なら空いています。2時間制です", [at(7, 30)]],
    ["zh", "七点半可以，七点满了", [at(7, 30), at(7)]],
    ["en", "We have 7:30 p.m., or eight o'clock", [at(7, 30), at(8)]],
    ["en", "half past seven works, seven thirty then", [at(7, 30)]],
    ["en", "a table at 8, for four people", [at(8)]],
    ["en", "at 4 people we need a deposit", []],
    ["fr", "20h30 ou vingt personnes, sinon 19 heures", [at(8, 30), at(7)]],
    ["fr", "à sept heures et demie", [at(7, 30)]],
    ["de", "Um halb acht oder 20 Uhr 15", [at(7, 30), at(8, 15)]],
    ["de", "vier Personen, am 26. Dezember", []],
  ])("%s: %s", (lang, text, wanted) => {
    expect(clocksIn(text, lang).sort()).toEqual([...wanted].sort());
  });

  it("reads a time the desk writes, and nothing else", () => {
    expect(faceOf("19:30")).toBe(at(7, 30));
    expect(faceOf("00:00")).toBe(0);
    for (const odd of ["7:30", "25:00", "19:60", "", "저녁"]) expect(faceOf(odd)).toBeUndefined();
  });

  it("finds a long number however it is written", () => {
    expect(longNumbers("010-1234-5678이고 네 명, 1234번 카드")).toEqual(["01012345678"]);
    expect(longNumbers("4111 1111 1111 1111")).toEqual(["4111111111111111"]);
    expect(longNumbers("12월 26일 19시 30분, 4명")).toEqual([]);
  });
});

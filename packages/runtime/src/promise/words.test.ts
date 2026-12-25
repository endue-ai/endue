import { describe, expect, it } from "vitest";
import { DEFAULT_POSTPONE_MS, saidOf } from "./words";

const TIMES = { morning: "07:00", evening: "18:00" };
const NOW = new Date(2026, 11, 14, 14, 0).getTime();
const MIN = 60_000;
const said = (line: string) => saidOf(line, NOW, TIMES);

describe("what a line asks of her promises", () => {
  it("reads a timer, a reminder and an event promise", () => {
    expect(said("5분 타이머")).toEqual({ ask: "timer", ms: 5 * MIN, about: "", todo: false });
    expect(said("라면 3분 타이머 맞춰줘")).toMatchObject({
      ask: "timer",
      ms: 3 * MIN,
      about: "라면",
    });
    expect(said("10분 뒤에 빨래 꺼내라고 알려줘")).toMatchObject({
      ask: "remind",
      at: NOW + 10 * MIN,
      relative: true,
      about: "빨래 꺼내라고",
    });
    expect(said("3시에 전화하라고 해줘")).toMatchObject({ ask: "remind", about: "전화하라고" });
    expect(said("회의 끝나면 말해줘")).toEqual({
      ask: "on",
      on: "meeting-end",
      about: "",
      todo: false,
    });
    expect(said("돌아오면 물 마시라고 말해줘")).toMatchObject({
      ask: "on",
      on: "back",
      about: "물 마시라고",
    });
    expect(said("작업 끝나면 알려줘")).toMatchObject({ ask: "on", on: "run-end" });
    expect(said("빌드 끝나면 알려줘")).toMatchObject({ ask: "on", on: "run-end", match: "build" });
    expect(said("set a timer for 5 minutes")).toMatchObject({ ask: "timer", ms: 5 * MIN });
    expect(said("remind me at 3pm to call mom")).toMatchObject({
      ask: "remind",
      at: new Date(2026, 11, 14, 15, 0).getTime(),
      about: "call mom",
    });
    expect(said("tell me when the meeting ends")).toMatchObject({ ask: "on", on: "meeting-end" });
  });

  it("reads what is asked of a promise that runs", () => {
    expect(said("얼마 남았어?")).toEqual({ ask: "left" });
    expect(said("how much time is left")).toEqual({ ask: "left" });
    expect(said("타이머 취소해")).toEqual({ ask: "cancel", kind: "timer", bare: false });
    expect(said("알림 꺼줘")).toEqual({ ask: "cancel", kind: "reminder", bare: false });
    expect(said("취소해")).toEqual({ ask: "cancel", bare: true });
    expect(said("10분 미뤄")).toEqual({ ask: "postpone", ms: 10 * MIN });
    expect(said("5분만 더")).toEqual({ ask: "postpone", ms: 5 * MIN });
    expect(said("미뤄줘")).toEqual({ ask: "postpone", ms: DEFAULT_POSTPONE_MS });
    expect(said("snooze 10 minutes")).toEqual({ ask: "postpone", ms: 10 * MIN });
    expect(said("타이머 뭐 있어?")).toEqual({ ask: "list" });
  });

  it("할 일에도 넣어줘 asks for an OS reminder too", () => {
    expect(said("3시에 보고서 내라고 알려줘 할 일에도 넣어줘")).toMatchObject({
      ask: "remind",
      about: "보고서 내라고",
      todo: true,
    });
    expect(said("할 일에도 넣어줘")).toEqual({ ask: "todo" });
  });

  it("a line about something else is not a promise", () => {
    expect(said("오늘 날씨 어때")).toBeUndefined();
    expect(said("3시에 회의 있어?")).toBeUndefined();
    expect(said("이 창 닫아줘")).toBeUndefined();
    // "this" is what the conversation knows: the brain fills it in.
    expect(said("내일 아침에 이거 다시 물어봐")).toBeUndefined();
    expect(said("10분 뒤에 다시 알려줘")).toMatchObject({ ask: "remind", about: "", again: true });
  });
});

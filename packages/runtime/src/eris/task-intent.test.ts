import { describe, expect, it } from "vitest";
import { taskIntent } from "./task-intent";

describe("a line about one of her tasks (ADR 0728)", () => {
  it.each([
    ["2번 멈춰", { act: "stop", target: { n: 2 } }],
    ["2번 작업 그만해", { act: "stop", target: { n: 2 } }],
    ["두 번째 거 취소해", { act: "stop", target: { n: 2 } }],
    ["그거 멈춰", { act: "stop", target: { last: true } }],
    ["메일 거 멈춰", { act: "stop", target: { words: ["메일"] } }],
    ["블로그 작업을 중단해줘", { act: "stop", target: { words: ["블로그"] } }],
    ["1번 어디까지 했어?", { act: "status", target: { n: 1 } }],
    ["메일 정리 어떻게 됐어", { act: "status", target: { words: ["메일", "정리"] } }],
    ["stop task 3", { act: "stop", target: { n: 3 } }],
    ["Cancel the second one.", { act: "stop", target: { n: 2 } }],
    ["stop the mail one", { act: "stop", target: { words: ["mail"] } }],
    ["how is task 1 going?", { act: "status", target: { n: 1 } }],
    ["2-1 멈춰", { act: "stop", target: { n: 2, part: 1 } }],
    ["2-3번 어디까지 했어?", { act: "status", target: { n: 2, part: 3 } }],
    ["stop task 1-2", { act: "stop", target: { n: 1, part: 2 } }],
  ])("reads %j", (line, intent) => {
    expect(taskIntent(line)).toEqual(intent);
  });

  it.each([
    "메일 정리해줘",
    "멈춰",
    "stop",
    "스팸 메일 그만 보내게 설정해 주고 결과를 정리해서 알려줘",
    "내일 일정 알려줘",
    "how is the weather",
  ])("leaves %j to her", (line) => {
    expect(taskIntent(line)).toBeNull();
  });
});

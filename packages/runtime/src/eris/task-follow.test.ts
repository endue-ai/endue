import { describe, expect, it } from "vitest";
import { followOf } from "./task-follow";

describe("a line that says it comes after a running task (ADR 0779)", () => {
  it("names the task by its number", () => {
    expect(followOf("1번 끝나면 중요한 것만 요약해서 보내 줘")).toEqual({ n: 1 });
    expect(followOf("2번 작업이 끝나고 나서 메일 써 줘")).toEqual({ n: 2 });
    expect(followOf("3번 다 하면 알려 줘")).toEqual({ n: 3 });
    expect(followOf("두 번째 거 끝나면 정리해 줘")).toEqual({ n: 2 });
    expect(followOf("when task 2 is done, send it to me")).toEqual({ n: 2 });
    expect(followOf("after task 3 tidy the desk")).toEqual({ n: 3 });
  });

  it("names the newest task by that one, or by saying nothing of which", () => {
    expect(followOf("그거 끝나면 결과 메일로 보내 줘")).toEqual({ last: true });
    expect(followOf("그거 하고 나서 창 정리해 줘")).toEqual({ last: true });
    expect(followOf("끝나면 알려 줘")).toEqual({ last: true });
    expect(followOf("이어서 요약도 해 줘")).toEqual({ last: true });
    expect(followOf("when that is done, summarise it")).toEqual({ last: true });
    expect(followOf("then send it to me")).toEqual({ last: true });
  });

  it("leaves every other line alone", () => {
    expect(followOf("메일 정리해 줘")).toBeNull();
    expect(followOf("끝나면?")).toBeNull();
    expect(followOf("1번 끝나면")).toBeNull();
    expect(followOf("2번 멈춰")).toBeNull();
    expect(followOf("오늘 끝나면 뭐 하지")).toBeNull();
    expect(followOf("0번 끝나면 해 줘")).toBeNull();
    expect(followOf("the meeting ends at 5")).toBeNull();
  });
});

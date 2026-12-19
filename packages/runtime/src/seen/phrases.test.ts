// "Stop remembering" and "forget the last ten minutes" without a brain, in the desk's six
// languages (ADR 0834, #1737).
import { describe, expect, it } from "vitest";
import { seenIntent } from "./phrases";

describe("what was on screen, said", () => {
  it("stops on a whole line in any of the six languages", () => {
    for (const line of [
      "stop remembering",
      "Stop remembering the screen.",
      "기억 그만",
      "화면 기억 꺼줘",
      "覚えるのをやめて",
      "别再记了",
      "Arrête de mémoriser l'écran !",
      "Hör auf, dir den Bildschirm zu merken.",
    ])
      expect(seenIntent(line), line).toEqual({ kind: "stop" });
    expect(seenIntent("stop")).toBeNull();
    expect(seenIntent("stop remembering to water the plants, it's done")).toBeNull();
  });

  it("forgets the minutes said, in digits or in words", () => {
    const said: [string, number][] = [
      ["forget the last ten minutes", 10],
      ["Forget the last 30 minutes", 30],
      ["forget the last hour", 60],
      ["forget the past two hours", 120],
      ["최근 10분 잊어", 10],
      ["지난 삼십분 지워줘", 30],
      ["한 시간 동안 본 거 잊어", 60],
      ["直近10分を忘れて", 10],
      ["忘掉最近十分钟", 10],
      ["忘掉最近半小时", 30],
      ["oublie les dix dernières minutes", 10],
      ["vergiss die letzten zehn Minuten", 10],
    ];
    for (const [line, minutes] of said)
      expect(seenIntent(line), line).toEqual({ kind: "forget", minutes });
    // Never more than a week back.
    expect(seenIntent("forget the last 99999 minutes")).toEqual({ kind: "forget", minutes: 10080 });
  });

  it("leaves every other line to her", () => {
    for (const line of [
      "그 부분 지워",
      "이분 잊어",
      "where was that price I saw?",
      "forget often minutes",
      "remind me in ten minutes",
    ])
      expect(seenIntent(line), line).toBeNull();
  });
});

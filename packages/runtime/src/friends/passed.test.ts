// @vitest-environment jsdom
/** What two Erises said to each other, in the task panel (ADR 0963): whole, as words only. */
import { afterEach, describe, expect, it } from "vitest";
import { mount, task } from "../shell/task-panel-fixtures";
import type { Passed } from "./shown";

const PASSED: Passed = {
  name: "지민",
  what: "dinner",
  lines: [
    { text: "다음 주 저녁은 화 · 수 · 목이 비어요", mine: true },
    { text: "화는 안 되고, 수 · 목 7시가 좋아요" },
    { text: "그럼 수요일 7시, 성수로 할게요", mine: true },
  ],
};

describe("Eris's task panel: what two Erises said", () => {
  let rig: ReturnType<typeof mount>;
  afterEach(() => {
    rig.dispose();
    rig.root.remove();
  });
  const open = (passed: Passed) => {
    rig = mount();
    rig.store.set({ lang: "ko", taskPanel: true, erisTasks: [task(1, 1, { passed })] });
    expect(rig.q(".task-passed")).toBeNull();
    rig.q<HTMLButtonElement>('[data-key="task-toggle-1"]')?.click();
    const said = [...rig.root.querySelectorAll(".task-passed .task-step")].map((li) =>
      [...li.querySelectorAll(".task-step-text > span")].map((span) => span.textContent),
    );
    return { said, title: rig.q(".task-passed .task-part-title")?.textContent };
  };

  it("lists every line with who said it, then what was told and what never is", () => {
    const { said, title } = open(PASSED);
    expect(title).toBe("지민 님의 Eris와 나눈 말");
    expect(said).toEqual([
      ["내 Eris", "다음 주 저녁은 화 · 수 · 목이 비어요"],
      ["지민의 Eris", "화는 안 되고, 수 · 목 7시가 좋아요"],
      ["내 Eris", "그럼 수요일 7시, 성수로 할게요"],
      ["오간 것", "비어 있는 저녁, 정한 시간과 장소"],
      ["안 나간 것", "일정 제목 · 참석자 · 위치 기록"],
    ]);
  });

  it("draws a friend's name as words, however it is written", () => {
    const name = "<img src=x onerror=alert(1)>";
    const { said } = open({ ...PASSED, name });
    expect(said[1]?.[0]).toBe(`${name}의 Eris`);
    expect(rig.q(".task-passed img")).toBeNull();
  });
});

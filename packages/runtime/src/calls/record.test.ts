// @vitest-environment jsdom
/** A call she made, in the task panel (ADR 0966): whole, as words only. */
import { afterEach, describe, expect, it } from "vitest";
import { mount, task } from "../shell/task-panel-fixtures";
import type { Called } from "./shown";

const CALLED: Called = {
  who: "소담",
  lines: [{ mine: true, text: "안녕하세요, AI 비서 Eris예요." }, { text: "네, 말씀하세요." }],
  ms: 64_000,
};

describe("Eris's task panel: a call she made", () => {
  let rig: ReturnType<typeof mount>;
  afterEach(() => {
    rig.dispose();
    rig.root.remove();
  });
  const open = (called: Called) => {
    rig = mount();
    rig.store.set({ lang: "ko", taskPanel: true, erisTasks: [task(1, 1, { called })] });
    expect(rig.q(".task-passed")).toBeNull();
    rig.q<HTMLButtonElement>('[data-key="task-toggle-1"]')?.click();
    const said = [...rig.root.querySelectorAll(".task-passed .task-step")].map((li) =>
      [...li.querySelectorAll(".task-step-text > span")].map((span) => span.textContent),
    );
    return { said, title: rig.q(".task-passed .task-part-title")?.textContent };
  };

  it("lists every line with who said it, how long it took, and that no sound is kept", () => {
    const { said, title } = open(CALLED);
    expect(title).toContain("소담");
    expect(title).toContain("1분 4초");
    expect(said.slice(0, 2)).toEqual([
      ["Eris", "안녕하세요, AI 비서 Eris예요."],
      ["소담", "네, 말씀하세요."],
    ]);
    expect(said).toHaveLength(3);
  });

  it("while it goes on has no length yet, and draws what they say as words", () => {
    const { ms: _, ...on } = CALLED;
    const text = "<img src=x onerror=alert(1)>";
    const { said, title } = open({ ...on, lines: [{ text }] });
    expect(title).not.toContain("·");
    expect(said[0]).toEqual(["소담", text]);
    expect(rig.q(".task-passed img")).toBeNull();
  });
});
